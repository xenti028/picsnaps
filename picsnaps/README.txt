PicSnaps
Run over localhost or https (the camera is blocked on plain file://):
  cd picsnaps && python3 -m http.server 8000   ->  open http://localhost:8000
Flow: how many photos -> fullscreen capture -> pick layout (+ mirror, drag/zoom) -> receipt + QR.
Settings (color-copy upload, printing, print brightness) are at the top of app.js (CONFIG).

Cloud copy: copy picsnaps.config.example.js to picsnaps.config.js and fill in your PicSnaps address + booth key (see ../README.md).
