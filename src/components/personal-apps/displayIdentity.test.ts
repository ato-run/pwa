import { describe, expect, it } from "vitest";
import { disambiguateVisibleNames, shortAppName } from "./displayIdentity";

describe("visible app names", () => {
  it("only adds the shortest unique suffix to colliding names", () => {
    const labels = disambiguateVisibleNames([
      { name: "Memos", id: "compute-first0001" },
      { name: "memos", id: "compute-second0001" },
      { name: "Calendar", id: "compute-third0001" },
    ]);
    expect(labels.get("compute-first0001")).toBe("t0001");
    expect(labels.get("compute-second0001")).toBe("nd0001");
    expect(labels.has("compute-third0001")).toBe(false);
  });
});


describe("app display names", () => {
  it("shortens a catalogue description without changing a personal rename", () => {
    expect(shortAppName("Tiny Photo — Undo turns the picture upside down", "Tiny Photo — Undo turns the picture upside down")).toBe("Tiny Photo");
    expect(shortAppName("My photos — revised", "Tiny Photo — Undo turns the picture upside down")).toBe("My photos — revised");
    expect(shortAppName("Image Converter", "Image Converter")).toBe("Image Converter");
  });
});
