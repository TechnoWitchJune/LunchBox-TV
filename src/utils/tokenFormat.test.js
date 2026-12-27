import { describe, it, expect } from "vitest";
import { looksLikeToken } from "./tokenFormat";

describe("looksLikeToken", () => {
  it("accepts a JWT-shaped Read Access Token", () => {
    expect(
      looksLikeToken("eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiIxIn0.abc-_123"),
    ).toBe(true);
    expect(looksLikeToken("  eyJa.b.c  ")).toBe(true);
  });
  it("rejects the short API key and junk", () => {
    expect(looksLikeToken("0123456789abcdef0123456789abcdef")).toBe(false);
    expect(looksLikeToken("eyJonlyonepart")).toBe(false);
    expect(looksLikeToken("")).toBe(false);
  });
});
