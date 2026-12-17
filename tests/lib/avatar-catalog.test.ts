import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  AVATAR_CATALOG,
  AVATAR_KEY_SET,
  VISUALSKILLS_ATTRIBUTION,
  VISUALSKILLS_URL,
  getAvatarLabel,
  getAvatarSrc,
  isAllowedAvatarKey,
} from "@/lib/avatar-catalog";

const CONTRACT_AVATAR_KEYS = [
  "corgi", "shiba", "cat", "tabby-cat", "calico-cat", "tuxedo-cat", "black-cat", "orange-cat",
  "siamese-cat", "ragdoll-cat", "maine-coon", "koala", "panda", "penguin", "owl", "frog",
  "whale", "capybara", "red-panda", "raccoon", "fox", "rabbit", "hedgehog", "otter",
  "seal", "turtle", "axolotl", "alpaca", "quokka", "narwhal", "flamingo", "bumblebee",
  "crocodile", "tiger", "squirrel", "elephant", "giraffe", "sloth", "octopus", "pufferfish",
] as const;

describe("lib/avatar-catalog", () => {
  it("contains all 40 exact contract keys with unique entries and localized labels", () => {
    expect(AVATAR_CATALOG).toHaveLength(40);
    expect(AVATAR_KEY_SET.size).toBe(40);
    expect(AVATAR_CATALOG.map((item) => item.key)).toEqual([...CONTRACT_AVATAR_KEYS]);

    for (const item of AVATAR_CATALOG) {
      expect(item.src).toBe(`/avatars/ip-as-logo/${item.key}.webp`);
      expect(item.labelZh.trim().length).toBeGreaterThan(0);
      expect(item.labelEn.trim().length).toBeGreaterThan(0);
    }
  });

  it("verifies every avatar .webp file exists on disk in public/avatars/ip-as-logo/", () => {
    const publicRoot = resolve(process.cwd(), "public");
    for (const item of AVATAR_CATALOG) {
      const filePath = resolve(publicRoot, item.src.replace(/^\//, ""));
      expect(existsSync(filePath), `Missing avatar asset: ${filePath}`).toBe(true);
    }
  });

  it("validates keys, resolves labels by locale, and includes VisualSkills commercial credit", () => {
    expect(isAllowedAvatarKey("corgi")).toBe(true);
    expect(isAllowedAvatarKey("shiba")).toBe(true);
    expect(isAllowedAvatarKey("../etc/passwd")).toBe(false);
    expect(isAllowedAvatarKey("")).toBe(false);

    expect(getAvatarSrc("corgi")).toBe("/avatars/ip-as-logo/corgi.webp");
    expect(getAvatarSrc("unknown")).toBeNull();
    expect(getAvatarLabel("corgi", "zh-CN")).toBe("柯基");
    expect(getAvatarLabel("corgi", "en")).toBe("Corgi");

    expect(VISUALSKILLS_URL).toBe("https://visualskills.dev/ip-as-logo");
    expect(VISUALSKILLS_ATTRIBUTION.zh).toContain("visualskills.dev");
    expect(VISUALSKILLS_ATTRIBUTION.en).toContain("visualskills.dev");
  });
});
