# Releasing Bloop

1. Update the version in `package.json`, `src-tauri/Cargo.toml`,
   `src-tauri/tauri.conf.json`, `packaging/store/make-store-msix.ps1`,
   `packaging/identity/AppxManifest.xml`, `docs/*.html`,
   `website/package.json` and `website/src/lib/site.ts`.
2. Run `build.cmd` for the portable exe, or `npm run tauri build` for the exe
   plus the NSIS setup and MSI bundles. Confirm `release\Bloop.exe` and both
   runtime files exist.
3. Build the portable ZIP from `README.txt`, `notifications-setup.cmd`,
   `packaging\identity`, `packaging\notifications-setup.ps1` and
   `release\Bloop.exe` + `PresentMon-2.3.1-x64.exe` + `WebView2Loader.dll`.
4. Generate `SHA256SUMS.txt` with `Get-FileHash -Algorithm SHA256`, and update
   `ZIP_SIZE`, `ZIP_SIZE_BYTES` and `SHA256` in `website/src/lib/site.ts`.
5. Create git tag `vX.Y.Z`, draft the GitHub release, attach the ZIP, setup,
   MSI and `SHA256SUMS.txt`.
6. For the Store, build the MSIX with `packaging/store/make-store-msix.ps1`
   and upload it to a Partner Center submission. Use the listing copy and
   declarations in `packaging/store/listing.md`.
7. Keep the public `docs/` pages (privacy, support, index) in sync with
   `PRIVACY.md` and `SUPPORT.md`; GitHub Pages serves them from `main`/`docs`,
   so push any changes before submitting the Store listing.

## Release notes template

### Bloop X.Y.Z

**Portable (Windows x64):** `Bloop-X.Y.Z-portable-x64.zip`

**Highlights**
- 

**Fixes**
- 

**Known limitations**
- GPU temperature needs an NVIDIA GPU with nvidia-smi; AMD/Intel report load and VRAM through Windows GPU counters.
- FPS capture and 1% lows are optional (one administrator prompt) and off until enabled.
- Notifications on the portable build need `notifications-setup.cmd`.
- The portable build is unsigned, so Windows SmartScreen may warn.
