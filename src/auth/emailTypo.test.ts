import { describe, it, expect } from "vitest";
import { suggestEmailCorrection } from "./emailTypo";

describe("suggestEmailCorrection", () => {
  it("suggests the obvious single-edit domain typos", () => {
    expect(suggestEmailCorrection("a@gmial.com")).toBe("a@gmail.com");
    expect(suggestEmailCorrection("a@gmai.com")).toBe("a@gmail.com");
    expect(suggestEmailCorrection("a@yahooo.com")).toBe("a@yahoo.com");
    expect(suggestEmailCorrection("a@hotmial.com")).toBe("a@hotmail.com");
  });

  it("preserves the local part exactly", () => {
    expect(suggestEmailCorrection("First.Last+tag@gmial.com")).toBe(
      "First.Last+tag@gmail.com",
    );
  });

  it("returns null for already-correct common domains", () => {
    expect(suggestEmailCorrection("a@gmail.com")).toBeNull();
    expect(suggestEmailCorrection("a@yahoo.co.jp")).toBeNull();
    expect(suggestEmailCorrection("a@icloud.com")).toBeNull();
  });

  it("returns null for unknown but plausible custom domains (no false positives)", () => {
    expect(suggestEmailCorrection("a@my-company.com")).toBeNull();
    expect(suggestEmailCorrection("a@ato.run")).toBeNull();
  });

  it("returns null for incomplete input", () => {
    expect(suggestEmailCorrection("a@")).toBeNull();
    expect(suggestEmailCorrection("no-at-sign")).toBeNull();
    expect(suggestEmailCorrection("a@localhost")).toBeNull();
    expect(suggestEmailCorrection("")).toBeNull();
  });
});
