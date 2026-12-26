import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { defaultHeartbeatPath, readHeartbeat, writeHeartbeat } from "@/worker/heartbeat";

describe("latido del worker", () => {
  it("escribe y lee el latido", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "fit-latido-"));
    try {
      const file = path.join(dir, "worker-heartbeat.json");
      const beat = { at: "2026-11-12T15:00:00.000Z", provider: "claude", model: "claude-sonnet-5-5", claudeVersion: "2.1.285", tokenIssued: "2026-11-12" };
      writeHeartbeat(file, beat);
      expect(readHeartbeat(file)).toEqual(beat);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sin archivo o con un archivo roto, null", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "fit-latido-"));
    try {
      expect(readHeartbeat(path.join(dir, "no-existe.json"))).toBeNull();
      writeFileSync(path.join(dir, "roto.json"), "{roto");
      expect(readHeartbeat(path.join(dir, "roto.json"))).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("va al lado de la base", () => {
    try {
      vi.stubEnv("DATABASE_PATH", "/data/fit.db");
      expect(defaultHeartbeatPath()).toBe(path.join("/data", "worker-heartbeat.json"));
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
