import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { bytes } from "./api";

describe("bytes", () => {
  it("uses Finder-style decimal units, never locale compact suffixes", () => {
    expect(bytes(0)).toBe("0 bytes");
    expect(bytes(512)).toBe("512 bytes");
    expect(bytes(1_500)).toBe("1.5 KB");
    expect(bytes(25_000_000)).toBe("25 MB");
    expect(bytes(49_000_000_000)).toBe("49 GB");
    expect(bytes(494_380_000_000)).toBe("494 GB");
    expect(bytes(1_230_000_000_000)).toBe("1.23 TB");
  });
});
