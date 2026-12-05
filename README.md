# Clean Scan – Image Scanner & Cleaner

Scan a photo or document with the camera (or pick one from the gallery) and
get a clean, clear image back: shadows removed, blur sharpened, contrast
and clarity restored. **Everything runs on the device — no image is ever
uploaded.**

> v1.0.0 — real working app, not a UI prototype. Processing is done by the
> on-device pixel enhancement engine (`src/services/enhance.ts`); there is
> no fake processing and no fake progress — progress is driven by the
> engine's real `ProcessingStage` values.

## Features

- **Scan with camera** (`expo-camera`) or **pick from gallery**
  (`expo-image-picker`)
- **Crop** before cleaning (`expo-image-manipulator`)
- **Clean up**: shadow removal, sharpening/deblur, clarity, brightness,
  denoise — sliders + named presets (Auto, Document, Photo, Sharp,
  Remove Shadows, Deblur)
- **Before/after result** screen with save-to-gallery and share
- **History** of cleaned images (persisted on-device, with delete/rename)
- **Settings**: theme (light/dark/system), output quality, max output
  dimension (default 1600px), auto-save to gallery
- Light/dark Material-style theme, teal accent

## How to run

```bash
cd image-scanner-cleaner
npm install
npm start            # Expo dev server (scan the QR code with Expo Go)
npm run android      # needs a connected device/emulator + EAS/local build
npm run ios          # macOS only
npm run web          # web preview (camera features limited)
```

Checks:

```bash
npm run typecheck    # tsc --noEmit (strict)
npm test             # jest (jest-expo preset)
```

## Project layout

```
App.tsx                  Entry: SafeAreaProvider + Settings/History providers + navigator
index.js                 registerRootComponent
app.json                 Expo config (package com.cleanscan.imagescanner)
src/
  theme.ts               Light/dark palette (teal), spacing, radius, typography, useTheme()
  types.ts               ImageAsset, EnhanceSettings, EnhanceMode, PresetName,
                         HistoryItem, ProcessingStage, defaults + presets
  store/AppContext.tsx   SettingsProvider + HistoryProvider (AsyncStorage-backed)
  navigation/            RootStackParamList (types.ts) + AppNavigator.tsx
  screens/               Splash, Onboarding, Home, Scan, Crop, Enhance,
                         Result, History, Settings
  services/
    enhance.ts           *** enhancement engine — owned by the engine agent ***
    imageIo.ts           *** image decode/encode helpers — owned by the engine agent ***
    historyStore.ts      AsyncStorage history persistence
    fileManager.ts       CleanScan folder in documentDirectory, save/copy/delete
    errors.ts            AppError + user-friendly messages
  utils/format.ts        formatBytes, formatDimensions, formatDate/Time, clamp
assets/                  icon.png, adaptive-icon.png, splash.png, favicon.png
```

## Navigation (contract)

Routes: `Splash`, `Onboarding`, `Home`, `Scan`, `Crop`, `Enhance`,
`Result`, `History`, `Settings`.

Params (see `src/navigation/types.ts`):

- `Crop { uri, width, height }`
- `Enhance { uri, width, height }`
- `Result { uri, originalUri, width, height, bytes, settings }`

Flow: `Splash → (Onboarding) → Home → Scan → Crop → Enhance → Result`.

## Honest limits (v1)

- **On-device pixel enhancement only.** Shadows, uneven lighting, mild
  blur and noise are improved with real image-processing (shadow
  correction, unsharp masking, contrast, denoise). Heavy blur or a
  badly out-of-focus photo **cannot be fully recovered** — detail that
  was never captured cannot be invented.
- **No AI super-resolution in v1.** No cloud upload, no server, no
  account. That is a privacy feature, and also the reason recovery has
  limits.
- Output is capped at 1600px on the longest side by default (Settings →
  max output dimension) to keep processing fast and memory-safe on
  phones. JPEG quality defaults to 0.9.
- Only JPEG/PNG input is supported in v1.

## Privacy

- Images never leave the device. No analytics, no ads, no account.
- Cleaned images are stored in the app's private `CleanScan` folder;
  saving to the photo library only happens when the user asks (or turns
  on auto-save in Settings).
- History can be deleted item-by-item or cleared entirely from the
  History screen; deleting a history item also deletes its output file.
