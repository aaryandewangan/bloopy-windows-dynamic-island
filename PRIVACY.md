# Bloop Privacy Policy

_Last updated: 23 December 2026_

Published online at
<https://aaryandewangan.github.io/bloopy-windows-dynamic-island/privacy.html>.

Bloop is a local-first Windows desktop companion published by Bloopy ("we",
"us"). It has no accounts, no ads, no analytics and no telemetry. This policy
explains what stays on your PC and what leaves it.

## Data stored on your PC

Bloop stores preferences (look, weather city, calendar notes, game HUD
settings, Bloop character, onboarding state) in `settings.json` under your
Windows AppData folder. Fetched lyrics are cached locally (for up to 14 days) so
repeats work offline; lyrics offset, per-game HUD profiles, notification
preferences and the game-HUD monitor option live in the same settings file.
The optional FPS helper writes temporary status files (FPS, 1% low and recent
frame times) under `%LOCALAPPDATA%\Bloop\fps`. This data never leaves your PC
and is removed when you uninstall the app.

## Data sent over the internet

Only when needed for a feature you use, and only the minimum required:

- **Weather:** your city name (or approximate city derived from your public IP)
  is sent to Open-Meteo. IP geolocation uses get.geojs.io, falling back to
  ipinfo.io; the result is cached locally.
- **Lyrics:** the song title/artist/album is sent to LRCLIB (lrclib.net); the
  returned lyrics are cached locally so the same track doesn't need to be
  fetched again.
- **Artwork:** the song/show/movie title is sent to the iTunes Search API or
  TVmaze when the playing app provides no artwork.

Request logs at those providers may include your IP address; their own privacy
policies apply. Bloop sends no identifiers, history or device IDs.

## Camera and microphone

Bloop shows which apps are using the camera or microphone by reading Windows'
local capability-access records, and can mute/unmute the default microphone.
The Privacy page's camera and microphone tests run entirely on your PC: the
preview is never recorded, saved or uploaded, and stops when you leave the page.

## Notifications and media

With your permission, Bloop reads Windows notifications and the active media
session (title, artist, playback state) through Windows' own APIs so it can show
them and react. Notification text is not sent anywhere. Grouping happens on
this PC, and snoozing only hides a notification in Bloop's page for the chosen
time (it stays in the Windows Action Center and returns when the snooze ends or
Bloop restarts).

## Audio, network and Bluetooth

The optional Media-page visualizer listens to your default audio output with
WASAPI loopback only while the Media page is open. Samples are reduced to 16
volume bands in memory and are never recorded, saved or transmitted. The
output switcher, Wi-Fi/Bluetooth radio toggles, Wi-Fi SSID/signal, network
speed and Bluetooth battery levels are read and changed locally through
Windows APIs; none of this is sent anywhere. GPU load and VRAM are read locally
from nvidia-smi when available or from Windows' GPU performance counters on
other adapters (AMD, Intel or NVIDIA).

## FPS capture (optional, off by default)

Enabling FPS capture shows one administrator prompt and registers a per-user
logon task that runs the bundled PresentMon 2.3.1 tool for the running game.
PresentMon uses Windows ETW only; Bloop never hooks or injects into games.
FPS data stays on your PC. You can disable it at any time in Settings.

## What we never do

No account, no telemetry, no crash uploads, no advertising, no selling data,
and no access to files beyond Bloop's own settings.

## Children

Bloop is a general-purpose desktop utility and is not directed to children
under 13.

## Your choices

Clear weather/lyrics data by clearing the app's local data or uninstalling.
Revoke notification access in Windows Settings > Privacy & security >
Notifications. Disable FPS capture in Settings, which removes the helper task.

## Contact

Questions about this policy: open an issue at
<https://github.com/aaryandewangan/bloopy-windows-dynamic-island/issues>.

