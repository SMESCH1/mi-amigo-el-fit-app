# Set de evaluación del texto libre

`texto-libre.jsonl` tiene frases con lo que debería salir de cada una. `npm run eval:texto` las corre por el pipeline real (las dos llamadas a Claude, los candidatos y los términos excluyentes) y muestra el acierto. Sirve para decidir con números antes y después de tocar un prompt o de cambiar de modelo (plan 9).

**Gasta cuota:** unas 2 llamadas por frase, más los reintentos. Se corre a demanda, nunca en CI ni en los tests.

## Cómo se corre

- **En el servidor, con el Claude real.** Dentro del contenedor del worker, que tiene el token, la versión de `claude` y la base:

  ```bash
  cd ~/mi-amigo-el-fit && docker compose exec worker node_modules/.bin/tsx scripts/eval-texto.ts --proveedor claude
  ```

  - `--solo 7` corre solo la frase 7.
  - Para probar otro modelo: `docker compose exec -e LLM_MODEL=<modelo> worker node_modules/.bin/tsx scripts/eval-texto.ts --proveedor claude`.
  - Tarda de 10 a 20 minutos con las 28 frases.
- **En la PC, sin gastar,** para probar el script o un caso nuevo: `npm run eval:texto -- --proveedor fake`. El proveedor falso no entiende nada: el acierto no dice nada de Claude.

**`--proveedor` es obligatorio,** `claude` o `fake`, sin valor por defecto. Sin él, el script explica las dos opciones, dice cuántas llamadas gastaría `claude` y termina sin llamar a nadie. Así no se gasta cuota por olvido.

La base solo se lee: cada frase corre sobre una copia en memoria de los alimentos (sin el diario), así lo que estima una no cambia los candidatos de la siguiente.

## Formato

Un JSON por línea. Las líneas vacías y las que empiezan con `//` se saltean.

```json
{"frase": "un plato de arroz blanco", "items": [{"alimento": "argenfoods:Cereales-2", "gramos": 200, "tolerancia": 0.35}], "nota": "opcional"}
```

- **`frase`:** lo que escribirías en la pestaña Texto, hasta 300 letras.
- **`items`:** lo que tendría que cargar, uno por alimento. El orden no importa.
- **`alimento`:** uno o una lista (vale cualquiera):
  - `"argenfoods:Cereales-2"`: ese alimento de ARGENFOODS, por su N°. Para encontrarlo: `npm run foods:search -- arroz` en la PC, que lo muestra entre corchetes;
  - `"estimado"`: uno que estimó Claude; `"estimado:empanada carne"`, además, con esas palabras en el nombre;
  - cualquier otro texto: palabras que tiene que tener el nombre (`"yogur de la casa"` para uno tuyo).
- **`gramos` y `tolerancia`:** la tolerancia es relativa; 0,25 (el valor por defecto) acepta ±25 %.

## Qué muestra

Una línea por frase (`ok` o `MAL`, con qué esperaba y qué salió) y al final:
- frases perfectas: todos los alimentos y los gramos bien, y nada de más;
- alimento correcto, sobre todos los ítems esperados;
- gramos dentro de la tolerancia, sobre los alimentos correctos;
- ítems de más y frases con error;
- alimentos nuevos estimados por Claude: si son muchos y son básicos, es la señal para la USDA (backlog);
- llamadas.

Las frases de ahora las escribió el agente que armó el plan 9. Conviene reemplazarlas por las tuyas, de las dos primeras semanas de uso.
