import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { applyTema, parseTema, readStoredTema, storeTema, TEMA_KEY, THEME_COLORS, themeColorMedia, type Tema } from "@/ui/tema";

const LIGHT = "(prefers-color-scheme: light)";
const DARK = "(prefers-color-scheme: dark)";
type Scheme = "light" | "dark";

/** Lo mínimo del DOM que tocan applyTema y public/tema.js: <html>, los meta theme-color y el <head>. */
function fakeDom(readyState: DocumentReadyState = "complete") {
  const rootAttrs = new Map<string, string>();
  const meta = (media: string, content: string) => {
    const attrs = new Map([
      ["name", "theme-color"],
      ["media", media],
      ["content", content],
    ]);
    return {
      getAttribute: (n: string) => attrs.get(n) ?? null,
      setAttribute: (n: string, v: string) => void attrs.set(n, v),
      removeAttribute: (n: string) => void attrs.delete(n),
    };
  };
  // Los dos de viewport.themeColor, como los renderiza Next.
  const nextMetas = () => [meta(LIGHT, THEME_COLORS.claro), meta(DARK, THEME_COLORS.oscuro)];
  const metas = nextMetas();
  const listeners = new Map<string, () => void>();
  const document = {
    readyState,
    head: {},
    documentElement: {
      getAttribute: (n: string) => rootAttrs.get(n) ?? null,
      setAttribute: (n: string, v: string) => void rootAttrs.set(n, v),
      removeAttribute: (n: string) => void rootAttrs.delete(n),
    },
    querySelectorAll: (selector: string) => (selector === 'meta[name="theme-color"]' ? [...metas] : []),
    addEventListener: (type: string, fn: () => void) => void listeners.set(type, fn),
  };
  const medias = () => metas.map((m) => m.getAttribute("media"));
  /** El color que usa el navegador: el content del primer meta cuyo media coincide. */
  const effective = (scheme: Scheme) =>
    metas
      .find((m) => {
        const media = m.getAttribute("media");
        if (media === null || media === "all") return true;
        if (media === "not all") return false;
        return media === (scheme === "dark" ? DARK : LIGHT);
      })
      ?.getAttribute("content");
  /** Next vuelve a crear los meta al navegar. */
  const recreate = () => metas.splice(0, metas.length, ...nextMetas());
  return { document, listeners, medias, effective, recreate, tema: () => rootAttrs.get("data-tema") };
}

const asDocument = (dom: ReturnType<typeof fakeDom>) => dom.document as unknown as Document;

const SCRIPT = readFileSync(path.join(process.cwd(), "public", "tema.js"), "utf8");

/** Corre public/tema.js con un localStorage que tiene `stored` (o que tira error) y un MutationObserver falso. */
function runScript(stored: string | null | Error, readyState: DocumentReadyState = "complete") {
  const dom = fakeDom(readyState);
  const observers: Array<() => void> = [];
  const localStorage = {
    getItem: (key: string) => {
      if (stored instanceof Error) throw stored;
      return key === TEMA_KEY ? stored : null;
    },
  };
  class MutationObserver {
    constructor(private readonly callback: () => void) {}
    observe() {
      observers.push(this.callback);
    }
  }
  vm.runInNewContext(SCRIPT, { document: dom.document, localStorage, MutationObserver });
  return { ...dom, observers };
}

describe("parseTema", () => {
  it("acepta claro y oscuro; cualquier otra cosa es Automático", () => {
    expect(parseTema("claro")).toBe("claro");
    expect(parseTema("oscuro")).toBe("oscuro");
    for (const value of [null, undefined, "", "auto", "dark", "Oscuro", 1, {}]) expect(parseTema(value)).toBe("auto");
  });
});

describe("themeColorMedia", () => {
  it("con el tema forzado prende el meta de su fondo y apaga el otro", () => {
    expect(themeColorMedia("oscuro", "#0F1013", DARK)).toBe("all");
    expect(themeColorMedia("oscuro", "#F2EFE8", LIGHT)).toBe("not all");
    expect(themeColorMedia("claro", "#f2efe8", LIGHT)).toBe("all");
    expect(themeColorMedia("claro", null, LIGHT)).toBe("not all");
  });

  it("en Automático devuelve el media original", () => {
    expect(themeColorMedia("auto", "#0F1013", DARK)).toBe(DARK);
    expect(themeColorMedia("auto", "#0F1013", null)).toBeNull();
  });
});

describe("applyTema", () => {
  it("pone data-tema y deja el color del tema con cualquier sistema, sin tocar el content", () => {
    const dom = fakeDom();
    applyTema(asDocument(dom), "oscuro");
    expect(dom.tema()).toBe("oscuro");
    expect(dom.effective("light")).toBe("#0F1013");
    expect(dom.effective("dark")).toBe("#0F1013");

    applyTema(asDocument(dom), "claro");
    expect(dom.tema()).toBe("claro");
    expect(dom.effective("light")).toBe("#F2EFE8");
    expect(dom.effective("dark")).toBe("#F2EFE8");
  });

  it("Automático saca data-tema y devuelve los media originales", () => {
    const dom = fakeDom();
    applyTema(asDocument(dom), "oscuro");
    applyTema(asDocument(dom), "auto");
    expect(dom.tema()).toBeUndefined();
    expect(dom.medias()).toEqual([LIGHT, DARK]);
    expect(dom.effective("light")).toBe("#F2EFE8");
    expect(dom.effective("dark")).toBe("#0F1013");
  });
});

describe("readStoredTema y storeTema", () => {
  function memoryStorage() {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
  }

  it("guarda claro u oscuro en fit-tema, y Automático borra la clave", () => {
    const storage = memoryStorage();
    storeTema(storage, "oscuro");
    expect(storage.data.get("fit-tema")).toBe("oscuro");
    expect(readStoredTema(storage)).toBe("oscuro");
    storeTema(storage, "auto");
    expect(storage.data.has("fit-tema")).toBe(false);
    expect(readStoredTema(storage)).toBe("auto");
  });

  it("si localStorage tira error, no rompe: lee Automático y no guarda", () => {
    const broken = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };
    expect(readStoredTema(broken)).toBe("auto");
    expect(() => storeTema(broken, "oscuro")).not.toThrow();
    expect(() => storeTema(broken, "auto")).not.toThrow();
  });
});

describe("public/tema.js", () => {
  it.each<Exclude<Tema, "auto">>(["claro", "oscuro"])("con %s guardado deja lo mismo que applyTema", (tema) => {
    const run = runScript(tema);
    expect(run.tema()).toBe(tema);
    const expected = fakeDom();
    applyTema(asDocument(expected), tema);
    expect(run.medias()).toEqual(expected.medias());
    expect(run.effective("light")).toBe(THEME_COLORS[tema]);
    expect(run.effective("dark")).toBe(THEME_COLORS[tema]);
  });

  it("deja que applyTema vuelva a Automático", () => {
    const run = runScript("oscuro");
    applyTema(asDocument(run), "auto");
    expect(run.medias()).toEqual([LIGHT, DARK]);
  });

  it("sin tema guardado, con un valor inválido o sin localStorage no toca nada", () => {
    for (const stored of [null, "azul", "auto", new Error("SecurityError")]) {
      const run = runScript(stored);
      expect(run.tema()).toBeUndefined();
      expect(run.medias()).toEqual([LIGHT, DARK]);
    }
  });

  it("si el documento se está parseando, corrige los meta en DOMContentLoaded", () => {
    const run = runScript("oscuro", "loading");
    expect(run.tema()).toBe("oscuro");
    expect(run.medias()).toEqual([LIGHT, DARK]);
    run.listeners.get("DOMContentLoaded")?.();
    expect(run.effective("light")).toBe("#0F1013");
  });

  it("corrige los meta que Next vuelve a crear al navegar, según el data-tema del momento", () => {
    const run = runScript("oscuro");
    expect(run.observers).toHaveLength(1);
    run.recreate();
    run.observers[0]();
    expect(run.effective("light")).toBe("#0F1013");

    // Claro elegido en Ajustes después de cargar: los meta nuevos quedan con el claro.
    applyTema(asDocument(run), "claro");
    run.recreate();
    run.observers[0]();
    expect(run.effective("dark")).toBe("#F2EFE8");

    // En Automático no los toca: Next los crea con el media de cada uno.
    applyTema(asDocument(run), "auto");
    run.recreate();
    run.observers[0]();
    expect(run.medias()).toEqual([LIGHT, DARK]);
  });
});
