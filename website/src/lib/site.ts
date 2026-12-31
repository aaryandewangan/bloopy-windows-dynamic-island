export const REPO_URL = "https://github.com/aaryandewangan/bloopy-windows-dynamic-island";

/** Empty for local dev; "/bloopy-windows-dynamic-island" for the GitHub Pages export (set in next.config.ts). */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** Raw `public/` assets are not rewritten by Next's basePath, so prefix them here. */
export const asset = (path: string) => `${BASE_PATH}${path}`;

export const VERSION = "3.0.1";

export const STORE_ID = "9P4CS1HW65DQ";
export const STORE_URL = `https://apps.microsoft.com/detail/${STORE_ID}?referrer=appbadge&mode=full`;

export const RELEASE_URL = `${REPO_URL}/releases/tag/v${VERSION}`;
export const DOWNLOAD_URL = `${REPO_URL}/releases/download/v${VERSION}/Bloop-${VERSION}-portable-x64.zip`;
export const SETUP_URL = `${REPO_URL}/releases/download/v${VERSION}/Bloop_${VERSION}_x64-setup.exe`;
export const MSI_URL = `${REPO_URL}/releases/download/v${VERSION}/Bloop_${VERSION}_x64-en-US.msi`;
export const SHA256_URL = `${REPO_URL}/releases/download/v${VERSION}/SHA256SUMS.txt`;

export const ZIP_SIZE = "18.07 MB";
export const ZIP_SIZE_BYTES = 18949097;

export const SHA256 = "51596d81d27931f87ad0c0026e82c1d91639450a308b829d21d2cf69a34d6605";

export const PRIVACY_URL = `${REPO_URL}/blob/main/PRIVACY.md`;
export const SUPPORT_URL = `${REPO_URL}/blob/main/SUPPORT.md`;
