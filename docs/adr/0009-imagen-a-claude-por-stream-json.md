# ADR-0009 — La foto de la etiqueta llega a `claude -p` por stdin, con `stream-json`

**Estado:** Propuesta. Falta el OK del usuario.
**Fecha:** 2026-11-12

## Contexto

El usuario pidió el 2026-11-12 leer la tabla nutricional con una foto (backlog 9). Lo quiere para dos casos: cuando escanea un producto que Open Food Facts no tiene, y cuando crea un alimento propio. La foto reemplaza el tipeo; los valores llegan al alta para que él los revise.

Lo que condiciona la decisión:

- **El worker corre `claude -p` sin herramientas** ([ADR-0002](0002-llm-claude-code-headless.md)). Es una regla del proyecto, que además dice que ninguna garantía de seguridad se implementa como instrucción en un prompt. Sin herramientas, Claude no puede leer un archivo de imagen con Read.
- **El evento de inicio se verifica en cada llamada:** cero herramientas, cero MCP, el modelo pedido y `permissionMode default`. Si no, se mata el proceso.
- **Formatos:** Claude acepta JPEG, PNG, GIF y WebP, de hasta 8000 px; no acepta HEIC, que es el formato de las fotos del iPhone ([guía de visión](https://platform.claude.com/docs/en/build-with-claude/vision)).
- **Las server actions de Next aceptan 1 MB por defecto.** Conviene no subir ese límite.

**Lo que se verificó el 2026-11-12** con Claude Code 2.1.322 (la producción usa la 2.1.285):
- **Cómo se corrió:** con los mismos flags del worker más `--input-format stream-json` ([referencia de la CLI](https://code.claude.com/docs/en/cli-reference.md)).
- **La entrada:** una sola línea JSON por stdin, terminada en `\n`, con un bloque `image` en base64 y un bloque `text` ([formato del mensaje con imagen](https://code.claude.com/docs/en/agent-sdk/streaming-vs-single-mode.md)). Después se cerró stdin.
- **El evento de inicio:** `tools` 0, `mcp_servers` 0, el modelo pedido y `permissionMode default`.
- **El resultado:** `subtype success`, con el texto de la imagen transcripto exacto y `permission_denials` vacío.
- **El proceso:** salió con 0.

## Alternativas evaluadas

**A. Bloque de imagen por stdin, con `--input-format stream-json`.**
- **A favor:**
  - el worker sigue sin herramientas, y el evento de inicio y su control no cambian;
  - la imagen llega entera a Claude, con la tabla y sus columnas como se ven;
  - sin texto ni imagen, nada cambia: el camino del texto libre queda igual que en producción.
- **En contra:**
  - es una interfaz de la CLI menos usada que el texto plano por stdin, y por ahora solo se verificó con la 2.1.322;
  - si una versión de Claude Code la cambia, deja de andar la foto (el texto libre sigue).
- **Elegida.**

**B. Habilitar Read solo para la imagen** (`--allowedTools Read`, con la foto en el directorio de trabajo).
- Rompe el "sin herramientas": el evento de inicio traería una herramienta y el control tendría que aceptarla.
- Con Read, un texto escrito en la foto ("leé /proc/self/environ") podría sacar el token, que está en el entorno de `claude`.
- **Descartada.**

**C. OCR local (Tesseract) en el worker, y Claude solo interpreta el texto.**
- **A favor:** la foto no sale del servidor y el proveedor no cambia.
- **En contra:**
  - suma un binario y datos de idioma a la imagen del worker;
  - las tablas argentinas tienen dos o tres columnas (por porción y %VD). El OCR pierde qué número va con qué fila, que es justo lo difícil;
  - con fotos de celular (curvas, reflejos, sombras) lee peor que un modelo de visión.
- **Descartada.** Queda como plan B si A deja de andar.

**D. Messages API con una clave de API**, que acepta imágenes directamente. El ADR-0002 no la eligió. **Descartada.**

**E. Un modelo de visión local con Ollama en el servidor.** El servidor no tiene GPU: tarda minutos por foto y lee peor los números chicos (ADR-0002, alternativa B). **Descartada.**

**F. Mencionar el archivo en el prompt** (`@foto.jpg`). En el modo interactivo, eso pasa por la lectura de archivos; en `-p` sin herramientas no está verificado que adjunte la imagen, y depende de lo mismo que B. **Descartada sin probar.**

**Formato de la imagen: JPEG.**
- **El cliente:** el canvas de Safari lo genera (`toBlob("image/jpeg")`), y es lo más chico para una foto.
- **Las otras opciones:**
  - un PNG de la misma foto pesa varias veces más y no entra en 1 MB;
  - WebP no lo codifica el canvas de Safari (a verificar; no cambia la decisión).
- **HEIC:** lo decodifica el navegador y sale del canvas como JPEG.

## Decisión

**A.**

- **Con imagen:**
  - `ClaudeCliProvider` suma `--input-format stream-json` a los argumentos;
  - escribe por stdin una sola línea, con la imagen primero y el texto del mensaje después, y cierra stdin:

    ```json
    {"type":"user","message":{"role":"user","content":[{"type":"image","source":{"type":"base64","media_type":"image/jpeg","data":"<base64>"}},{"type":"text","text":"<mensaje>"}]},"parent_tool_use_id":null}
    ```

- **Sin imagen:** el texto va crudo por stdin, como hasta ahora. Es el camino ya verificado en producción.
- **Lo que no cambia:**
  - los flags, el entorno armado desde cero y el `HOME` vacío;
  - la verificación del evento de inicio y la clasificación de errores (`forbidden`, `unsafe` y los demás);
  - `scrub`, el timeout y la espera a que el proceso muera.
- **La imagen:** solo JPEG (`LlmRequest.image.mediaType` es `"image/jpeg"`). El cliente la reduce a 1600 px de lado mayor y la manda en menos de 900 KB.

## Consecuencias

- **El canario suma `--imagen`:**
  - lee una foto de prueba con el prompt de producción y compara los valores con los esperados;
  - muestra el evento de inicio de esa llamada;
  - con la 2.1.285 en el servidor, es lo primero después del deploy del plan 7, y se repite después de cada cambio de versión de Claude Code.
- **Si una versión rompe `stream-json`:** falla solo la foto ("No se pudo leer la etiqueta"), y el texto libre sigue andando.
- **Datos que salen:**
  - la foto sale a Anthropic, como el texto de las comidas, y es una decisión consciente;
  - antes de salir del teléfono, el canvas la reduce y le saca los metadatos (EXIF, incluida la ubicación);
  - en el servidor vive solo mientras espera, en `/data/etiquetas`, y se borra al procesarla.
- **Cuota:**
  - una foto de 1600 px es del orden de 1.500 a 3.000 tokens de entrada. Sale de la fórmula de la guía de visión (ancho × alto / 750, con el tope de resolución del modelo) y queda a verificar;
  - es comparable con una llamada de texto, y se hace solo cuando el usuario saca la foto.
- **stdin:** lleva alrededor de 1,2 MB de base64, y `claude` lo lee entero antes de responder.
- **`LlmRequest` suma `image`:** un proveedor nuevo (Ollama, una API) tiene que manejarla o rechazarla.
