# FieldTrack – Android employee app

Native Kotlin app (Jetpack Compose, Hilt, Room, WorkManager, Fused Location, CameraX + ML Kit) for the
field staff side of FieldTrack. It talks to the NestJS API in `apps/api` using the same contract.

## Requirements

- Android Studio (any 2026 release) or JDK 21 + Android SDK command-line tools
- Android SDK Platform **37.2** (`sdkmanager "platforms;android-37.2"`) – current AndroidX/Compose libraries need it
- Gradle 9.4.1 via the wrapper (`./gradlew`), Android Gradle Plugin 9.2.1

`minSdk 26` (Android 8.0), `targetSdk 36`, `compileSdk 37.2`.

## Two builds: `play` and `direct`

| Flavor | Output | Updates | Use |
| --- | --- | --- | --- |
| `play` | `./gradlew bundlePlayRelease` → `app/build/outputs/bundle/playRelease/app-play-release.aab` | Google Play (no `REQUEST_INSTALL_PACKAGES`, no self-signature check, because Play re-signs) | Upload to Play Console |
| `direct` | `./gradlew assembleDirectRelease` → `app/build/outputs/apk/direct/release/app-direct-release.apk` | the app downloads and installs new APKs itself | APK you send to phones |

The privacy policy link in the app is `ftPrivacyUrl` (default `https://tracking.indiapmc.com/privacy`). Publishing a newer
version in the admin dashboard makes Play installs show an "Update on Google Play" prompt, so publish it there only after
Play has released that version. A phone moving between the two builds is signed with a different key, so the admin has
to reset its device binding.

## Build types

| Build type | Application id | Server | Cleartext HTTP | Cert pinning | Use |
| --- | --- | --- | --- | --- | --- |
| `debug` | `com.pmcyellowpages.smarttrack.debug` | `ftDebugBaseUrl` (default: local API) | allowed | off | development, local API |
| `staging` | `com.pmcyellowpages.smarttrack.staging` | `ftStagingBaseUrl` (GoDaddy preview link) | allowed | off | field tests |
| `release` | `com.pmcyellowpages.smarttrack` | `ftReleaseBaseUrl` (final domain) | **blocked** | `ftCertPins` | employees |

The three can be installed side by side. The base URL only ever comes from `BuildConfig.BASE_URL`.
Debug builds also have **Settings → Developer: server connection**, where you can override the URL at runtime
(handy when your laptop's LAN IP changes) and call `GET /health/ready`.

### Build variables (Gradle properties)

Pass with `-P` on the command line or put them in `~/.gradle/gradle.properties` (never commit secrets):

| Property | Meaning | Default |
| --- | --- | --- |
| `ftLocalBaseUrl` | fallback for all three types | `https://tracking.indiapmc.com/api/v1/` |
| `ftDebugBaseUrl` / `ftStagingBaseUrl` / `ftReleaseBaseUrl` | per build type base URL, must end in `/api/v1/` | `ftLocalBaseUrl` |
| `ftCompanyName` | shown in the notification "On duty – location shared with …" | `your company` |
| `ftVersionCode` / `ftVersionName` | app version | `1` / `1.0.0` |
| `ftCertPins` | release only, comma-separated `sha256/…=` pins (primary + backup) | none |
| `ftSigningCertSha256` | release only, SHA-256 of your signing cert; the app refuses to run if re-signed | none |
| `ftFcmAppId`, `ftFcmApiKey`, `ftFcmProjectId`, `ftFcmSenderId` | Firebase app values (push). Push is off when empty | none |

Point at a backend, for example a phone on the same Wi-Fi as your laptop running `npm run dev`:

```bash
./gradlew assembleDirectDebug -PftDebugBaseUrl=http://192.168.1.20:3000/api/v1/
```

On the Android emulator use `http://10.0.2.2:3000/api/v1/`.

When the production domain is final:

```bash
./gradlew assembleDirectRelease \
  -PftReleaseBaseUrl=https://track.example.com/api/v1/ \
  -PftCompanyName="Example Pvt Ltd" \
  -PftCertPins=sha256/PRIMARY=,sha256/BACKUP= \
  -PftSigningCertSha256=AB:CD:...
```

Get a pin with:

```bash
openssl s_client -connect track.example.com:443 -servername track.example.com </dev/null | openssl x509 -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64
```

## Signing

Release and staging use `keystore.properties` in this folder if it exists (it is git-ignored), otherwise the debug key.

```properties
storeFile=fieldtrack-release.jks
storePassword=…
keyAlias=fieldtrack
keyPassword=…
```

Create the keystore once and **back it up in two safe places**; losing it means every employee must uninstall to update:

```bash
keytool -genkeypair -v -keystore fieldtrack-release.jks -alias fieldtrack -keyalg RSA -keysize 4096 -validity 10000
```

APKs are signed with v2 + v3 schemes. Print the certificate SHA-256 for `ftSigningCertSha256` with
`keytool -list -v -keystore fieldtrack-release.jks -alias fieldtrack`.

Register the package name `com.pmcyellowpages.smarttrack` under Android developer verification in Play Console before the 2027
enforcement so sideloaded installs keep working.

## Publishing an update

1. Bump `ftVersionCode`, build and sign the `direct` release APK.
2. Upload it to the company website (HTTPS) and compute `shasum -a 256 app-direct-release.apk`.
3. Add it in the admin dashboard (App versions): version code, name, download URL, SHA-256, min supported code, force flag.
4. Phones check on launch and daily (and on the `UPDATE_AVAILABLE` push), download with DownloadManager, verify the
   SHA-256 and open the package installer. `forceUpdate` / `minSupportedCode` show a blocking screen.

## Push (FCM)

No `google-services.json` is needed: set the four `ftFcm*` properties from your Firebase Android app and give the API
the matching service account (`FIREBASE_SERVICE_ACCOUNT_B64`). Handled data messages (key `type`):
`CONFIG_UPDATED`, `FORCE_PUNCH_OUT`, `LOCATE_NOW`, `DEVICE_UNBOUND`, `UPDATE_AVAILABLE`.

## How tracking works

- Location is collected **only** while a session is active (Punch In → Punch Out), by the foreground service
  `TrackingService` (`foregroundServiceType="location"`) with a persistent notification.
- Moving: every `trackingIntervalSec` (60 s default), high accuracy. Stationary (speed < 1 m/s for 5 fixes):
  every `stationaryIntervalSec` (180 s), balanced power. Never faster than 30 s.
- Every fix is stored in Room; poor fixes are flagged `lowAccuracy`, mock fixes `isMock`. Uploads go in gzip batches
  when 20 points are waiting or every `uploadIntervalSec`, and immediately on Punch Out. Heartbeat every 5 min.
- Offline: punches, visits, points and events queue locally and sync in order when the network returns
  (WorkManager with exponential backoff). Up to 7 days / 50,000 points are kept.
- Recovery: `START_STICKY`, restart alarm on swipe-away, 5-min Doze-safe alarm + 15-min WorkManager watchdog,
  `BOOT_COMPLETED` restart. If Android refuses, the employee sees "Tracking stopped – tap to resume" and the server
  gets `SERVICE_KILLED` / `SERVICE_RESTARTED` events with the gap.
- Device events: `GPS_OFF/ON`, `PERMISSION_REVOKED/RESTORED`, `MOCK_DETECTED`, `AIRPLANE_ON/OFF`,
  `NETWORK_LOST/RESTORED`, `LOW_BATTERY` (15 % and 5 %), `TIME_TAMPER`, `DEV_OPTIONS_ON`, `REBOOT`, `SHUTDOWN`,
  `APP_UPDATED`.

## OEM setup notes

Indian-market phones kill background apps aggressively. The permission wizard opens the right screen for each brand;
these are the manual paths if a deep link does not work. See also https://dontkillmyapp.com.

| Brand | What to turn on |
| --- | --- |
| Xiaomi / Redmi / Poco (MIUI / HyperOS) | Security app → Permissions → **Autostart** → FieldTrack on. App info → Battery saver → **No restrictions**. Lock the app in Recents (swipe down on the card). |
| Vivo / iQOO (Funtouch / OriginOS) | i Manager → App manager → **Autostart** → on. Settings → Battery → **Background power consumption** → allow. |
| Oppo (ColorOS) | Settings → App management → FieldTrack → **Allow auto launch**, **Allow background activity**. Battery → app battery management → don't optimise. |
| Realme (realme UI) | Same as Oppo: **Auto launch** on, Battery usage → **Allow background activity**. |
| OnePlus (OxygenOS) | Battery → Battery optimisation → FieldTrack → **Don't optimise**. Advanced → Recent app management → normal clear. |
| Samsung (One UI) | Settings → Battery → Background usage limits → add FieldTrack to **Never sleeping apps**. App info → Battery → **Unrestricted**. |
| Huawei / Honor | Phone Manager → App launch → FieldTrack → **Manage manually**, all three toggles on. |

## Tests

```bash
./gradlew testDirectDebugUnitTest testPlayDebugUnitTest
```

Covers the point filter, km estimator, adaptive rate, blink liveness, validators, config/envelope parsing and
error-code mapping. Field testing must be done on real phones – see `docs/test-report.md` for the matrix.

## Project layout

```
app/src/main/java/com/fieldtrack/app/
  core/        network (Retrofit, auth refresh, gzip), database (Room), prefs (DataStore), security
               (Tink token store, integrity checks), device state, permissions, OEM helpers, logging
  domain/      SessionManager (punch in/out), repositories, photo compression, validators, error messages
  tracking/    TrackingService, LocationCollector, PointFilter, KmEstimator, AdaptiveRateController,
               SyncEngine, workers, watchdog, boot/alarm receivers, FCM, notifications
  feature/     auth, onboarding (consent + wizard + checklist), attendance (home, camera, punch),
               visits, summary (today/history), settings (+ debug), update
  ui/          MainActivity, navigation, theme, shared components
```
