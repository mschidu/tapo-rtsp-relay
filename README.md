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
2. Build and start the container:
   ```bash
   docker-compose up -d --build
   ```
3. The dashboard is now available at **[http://localhost:3000](http://localhost:3000)**.
4. Video recordings you trigger in the dashboard will be saved automatically to your host machine in the `./recordings` folder!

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
