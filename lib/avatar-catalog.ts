export const VISUALSKILLS_URL = "https://visualskills.dev/ip-as-logo" as const;

export const VISUALSKILLS_ATTRIBUTION = {
  zh: "图来自 visualskills.dev 的 IP as Logo 图库，可免费商用。",
  en: "Avatars from visualskills.dev IP as Logo gallery, free for commercial use.",
} as const;

export interface AvatarOption {
  readonly key: AvatarKey;
  readonly src: `/avatars/ip-as-logo/${AvatarKey}.webp`;
  readonly labelZh: string;
  readonly labelEn: string;
}

const RAW_AVATAR_CATALOG = [
  { key: "corgi", labelZh: "柯基", labelEn: "Corgi" },
  { key: "shiba", labelZh: "柴犬", labelEn: "Shiba" },
  { key: "cat", labelZh: "小猫", labelEn: "Cat" },
  { key: "tabby-cat", labelZh: "狸花猫", labelEn: "Tabby Cat" },
  { key: "calico-cat", labelZh: "三花猫", labelEn: "Calico Cat" },
  { key: "tuxedo-cat", labelZh: "奶牛猫", labelEn: "Tuxedo Cat" },
  { key: "black-cat", labelZh: "黑猫", labelEn: "Black Cat" },
  { key: "orange-cat", labelZh: "橘猫", labelEn: "Orange Cat" },
  { key: "siamese-cat", labelZh: "暹罗猫", labelEn: "Siamese Cat" },
  { key: "ragdoll-cat", labelZh: "布偶猫", labelEn: "Ragdoll Cat" },
  { key: "maine-coon", labelZh: "缅因猫", labelEn: "Maine Coon" },
  { key: "koala", labelZh: "考拉", labelEn: "Koala" },
  { key: "panda", labelZh: "熊猫", labelEn: "Panda" },
  { key: "penguin", labelZh: "企鹅", labelEn: "Penguin" },
  { key: "owl", labelZh: "猫头鹰", labelEn: "Owl" },
  { key: "frog", labelZh: "青蛙", labelEn: "Frog" },
  { key: "whale", labelZh: "鲸鱼", labelEn: "Whale" },
  { key: "capybara", labelZh: "卡皮巴拉", labelEn: "Capybara" },
  { key: "red-panda", labelZh: "小熊猫", labelEn: "Red Panda" },
  { key: "raccoon", labelZh: "浣熊", labelEn: "Raccoon" },
  { key: "fox", labelZh: "狐狸", labelEn: "Fox" },
  { key: "rabbit", labelZh: "兔子", labelEn: "Rabbit" },
  { key: "hedgehog", labelZh: "刺猬", labelEn: "Hedgehog" },
  { key: "otter", labelZh: "水獭", labelEn: "Otter" },
  { key: "seal", labelZh: "海豹", labelEn: "Seal" },
  { key: "turtle", labelZh: "乌龟", labelEn: "Turtle" },
  { key: "axolotl", labelZh: "六角恐龙", labelEn: "Axolotl" },
  { key: "alpaca", labelZh: "羊驼", labelEn: "Alpaca" },
  { key: "quokka", labelZh: "短尾矮袋鼠", labelEn: "Quokka" },
  { key: "narwhal", labelZh: "独角鲸", labelEn: "Narwhal" },
  { key: "flamingo", labelZh: "火烈鸟", labelEn: "Flamingo" },
  { key: "bumblebee", labelZh: "大黄蜂", labelEn: "Bumblebee" },
  { key: "crocodile", labelZh: "鳄鱼", labelEn: "Crocodile" },
  { key: "tiger", labelZh: "老虎", labelEn: "Tiger" },
  { key: "squirrel", labelZh: "松鼠", labelEn: "Squirrel" },
  { key: "elephant", labelZh: "大象", labelEn: "Elephant" },
  { key: "giraffe", labelZh: "长颈鹿", labelEn: "Giraffe" },
  { key: "sloth", labelZh: "树懒", labelEn: "Sloth" },
  { key: "octopus", labelZh: "章鱼", labelEn: "Octopus" },
  { key: "pufferfish", labelZh: "河豚", labelEn: "Pufferfish" },
] as const;

export type AvatarKey = (typeof RAW_AVATAR_CATALOG)[number]["key"];

export const AVATAR_CATALOG: readonly AvatarOption[] = RAW_AVATAR_CATALOG.map(
  (item) => ({
    key: item.key,
    src: `/avatars/ip-as-logo/${item.key}.webp` as const,
    labelZh: item.labelZh,
    labelEn: item.labelEn,
  }),
);

const AVATAR_BY_KEY = new Map<string, AvatarOption>(
  AVATAR_CATALOG.map((item) => [item.key, item]),
);

export const AVATAR_KEY_SET: ReadonlySet<string> = new Set(AVATAR_BY_KEY.keys());

export function isAllowedAvatarKey(value: unknown): value is AvatarKey {
  return typeof value === "string" && AVATAR_KEY_SET.has(value);
}

export function getAvatarOption(
  key: string | null | undefined,
): AvatarOption | undefined {
  if (!key) return undefined;
  return AVATAR_BY_KEY.get(key.trim());
}

export function getAvatarSrc(key: string | null | undefined): string | null {
  return getAvatarOption(key)?.src ?? null;
}

export function getAvatarLabel(
  key: string | null | undefined,
  locale: string,
): string | null {
  const option = getAvatarOption(key);
  if (!option) return null;
  return locale.toLowerCase().startsWith("zh") ? option.labelZh : option.labelEn;
}
