# FieldTrack Android – Test report

Build: `debug` 1.0.0 (1) · API: local (`http://192.168.29.119:3000/api/v1/`) · Date: 2026-12-09

## Automated

| Suite | Result |
| --- | --- |
| Unit tests (`./gradlew testDebugUnitTest`): point filter, km estimator, adaptive rate, blink liveness, validators, config/envelope/batch parsing, error-code mapping | see build log – fill in pass count |
| Instrumented tests (permission wizard on API 26/29/31/33/34/36, Room migrations) | **not run yet** – needs emulators/devices |
| GPX route playback, 8-hour simulated shift | **not run yet** |

## Field test matrix (to fill on real phones)

Mark ✅ / ❌ and note the gap (minutes) seen on the admin map.

| Scenario | Xiaomi/Redmi | Vivo | Oppo/Realme | Samsung | Notes |
| --- | --- | --- | --- | --- | --- |
| Punch in with selfie + blink, online | | | | | |
| Punch in offline (airplane mode), sync later | | | | | |
| Screen off 2+ hours, continuous points | | | | | |
| App swiped from recents | | | | | |
| Airplane mode 30 min mid-shift (points kept, synced after) | | | | | |
| Reboot mid-shift (REBOOT event, tracking resumes) | | | | | |
| GPS turned off (GPS_OFF event + notification) | | | | | |
| Background location revoked (PERMISSION_REVOKED) | | | | | |
| Mock-location app installed (punch in blocked, MOCK_DETECTED) | | | | | |
| Manual time change (TIME_TAMPER) | | | | | |
| Client visit check-in / check-out, with photo | | | | | |
| Auto punch-out at shift end | | | | | |
| Admin force punch-out (FCM) | | | | | |
| In-app update download + SHA-256 + install | | | | | |
| Battery drain over 8 h (target ≤ 10 %) | | | | | |
