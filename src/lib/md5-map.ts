import defaultMd5Map from "@/data/md5-map.json";

export const KNOWN_MD5_MAP: Record<string, string> = {
  ...(defaultMd5Map as Record<string, string>),
};

/**
 * Dynamically registers an MD5 hash mapping in memory.
 */
export function registerMd5MappingInMemory(hash: string, plaintext: string): void {
  const cleanHash = hash.trim().toLowerCase();
  const cleanName = plaintext.trim();
  if (cleanHash && cleanName) {
    KNOWN_MD5_MAP[cleanHash] = cleanName;
  }
}

/**
 * Replaces the in-memory MD5 map entries with values loaded from storage.
 */
export function hydrateMd5Map(entries: Record<string, string>): void {
  for (const [hash, plaintext] of Object.entries(entries)) {
    registerMd5MappingInMemory(hash, plaintext);
  }
}

/**
 * Resolves an MD5 hash string to its human-readable plaintext name if available.
 */
export function resolveMd5(hash: string, customMap?: Record<string, string>): string {
  const cleanHash = hash.trim().toLowerCase();
  if (customMap && customMap[cleanHash]) {
    return customMap[cleanHash];
  }
  return KNOWN_MD5_MAP[cleanHash] || hash;
}

/**
 * Parses path parts into top project hash and game name.
 */
export function parseFolderPath(
  relativePath: string,
  customMap?: Record<string, string>
): {
  topFolderHash: string;
  topFolderName: string;
  gameFolderHash: string;
  gameName: string;
} {
  const parts = relativePath.split("/").map((p) => p.trim()).filter(Boolean);
  const topFolderHash = parts[0] || relativePath;
  const gameFolderHash = parts[parts.length - 1] || relativePath;
  const topFolderName = resolveMd5(topFolderHash, customMap);
  const gameName = resolveMd5(gameFolderHash, customMap);

  return {
    topFolderHash,
    topFolderName,
    gameFolderHash,
    gameName,
  };
}

/**
 * Formats a relative path into a clear label showcasing the Top Project Folder first.
 */
export function getFolderDisplayName(
  relativePath: string,
  customMap?: Record<string, string>
): string {
  const { topFolderHash, topFolderName, gameFolderHash, gameName } = parseFolderPath(relativePath, customMap);
  const isTopDecrypted = topFolderName !== topFolderHash;
  const isGameDecrypted = gameName !== gameFolderHash;

  const topLabel = isTopDecrypted ? topFolderName : topFolderHash.slice(0, 8);
  const gameLabel = isGameDecrypted ? gameName : gameFolderHash.slice(0, 8);

  return `📦 [${topLabel}] 🎮 ${gameLabel}`;
}
