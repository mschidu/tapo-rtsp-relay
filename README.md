# Tapo Web RTSP Relay

A fast, lightweight Node.js web application that proxies your local Tapo Camera RTSP feeds directly to any modern web browser.

It utilizes a backend `node-rtsp-stream` websocket proxy and a frontend `JSMpeg` player to provide extremely low latency (< 1s) live feeds of multiple cameras in a sleek, dark-mode CSS Grid dashboard.

It also supports direct RTSP Audio passthrough and a built-in Recording Engine that writes high-quality `.mp4` video segments straight to your disk.

---

## 📸 Retrieving Tapo RTSP Credentials

Before you can add your camera to the web dashboard, you must create a standalone "Device Account" from the official TP-Link Tapo App on your phone.

1. Open the **Tapo App** on your smartphone.
2. Tap on your specific camera.
3. Tap the **Gear Icon (Settings)** in the top right.
4. Go to **Advanced Settings**.
5. Select **Device Account**.
6. Create an intuitive Username (e.g., `admin`) and Password. Save these to use for the RTSP string!

The format you will use to connect your camera is:
`rtsp://[username]:[password]@[camera-ip-address]:554/stream1`
*(Note: `stream1` is high quality, `stream2` is a lower quality 360p sub-stream).*

---

## 🐳 Running with Docker (Recommended)

Docker handles all system dependencies (like FFmpeg) and runs the application in a clean environment.

### Prerequisites
- [Docker & Docker Compose](https://docs.docker.com/get-docker/) installed.

### Start the Application
1. Open a terminal to this project directory.
2. Copy the environment example and add your real RTSP URLs:
   ```bash
   cp .env.example .env
   nano .env
   ```
3. Build and start the containers:
   ```bash
   docker-compose up -d --build
   ```
4. The live relay dashboard is available at **[http://localhost:3000](http://localhost:3000)**.
5. Frigate is available at **[http://localhost:5000](http://localhost:5000)**.

### Frigate Recording

Frigate owns camera recording and retention in this setup.

It records the configured cameras from **09:00 to 19:00, Monday through Saturday**. A small scheduler sidecar publishes MQTT commands to Frigate:

```text
frigate/kitchen/recordings/set -> ON/OFF
frigate/living/recordings/set  -> ON/OFF
```

Recordings older than **7 days** are deleted automatically.

Frigate recordings are stored in:

```text
./frigate/storage
```

The original Node relay is still useful for low-latency live viewing, but its scheduled recording is disabled by default so it does not duplicate Frigate recordings. Manual recording from the dashboard still works.

The RTSP URLs are read from `.env` and passed into Frigate. If your password contains `@`, encode it as `%40`.

You can override the Frigate scheduler defaults in `docker-compose.yml`:

```yaml
environment:
  - TZ=Asia/Kolkata
  # ISO weekday numbers: Monday=1, ..., Saturday=6, Sunday=7
  - RECORDING_DAYS=1,2,3,4,5,6
  - RECORDING_START_HOUR=9
  - RECORDING_END_HOUR=19
```

Frigate’s retention is configured in `frigate/config.yml`.

### Relay Camera Persistence

Camera definitions added through the relay dashboard are persisted in `./data/cameras.json`, so live streams resume after restart.

To re-enable the Node relay's old scheduled recorder, set:

```yaml
SCHEDULED_RECORDING_ENABLED=true
```

For this Frigate-owned setup, leave it disabled.

### Stop the Application
```bash
docker-compose down
```

---

## 💻 Running Locally without Docker

If you prefer to run it bare-metal, it's just as simple.

### Prerequisites
- [Node.js](https://nodejs.org/) (v16+) installed.
- **FFmpeg** installed on your system.
  - Mac: `brew install ffmpeg`
  - Linux: `sudo apt-get install ffmpeg`
  - Windows: Download via [Gyan.dev](https://www.gyan.dev/ffmpeg/builds/) or `winget install ffmpeg`

### Setup and Start
1. Open a terminal to this project directory.
2. Install the Node dependencies:
   ```bash
   npm install
   ```
3. Start the application:
   ```bash
   node server.js
   ```
4. Access the dashboard at **[http://localhost:3000](http://localhost:3000)**. Video recordings will be saved in the local `./recordings` folder.

---

## How it works

1. **Backend**: Express.js server spawns `ffmpeg` processes that convert raw RTSP feeds (H.264) into an MPEG1 stream and transcodes audio on the fly. It serves them via WebSockets sequentially across ports `9999-10020`.
2. **Frontend**: Simple Vanilla JS application connects to those WebSockets and decodes the MPEG stream using `JSMpeg`, rendering everything locally inside HTML `<canvas>` elements.
3. **Recording Engine**: Clicking 'Record' on the frontend triggers an API hit that spawns a dedicated local `ffmpeg` process pulling a pure copy of the camera feed and writing it to `.mp4`.
