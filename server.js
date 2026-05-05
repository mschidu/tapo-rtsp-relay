const express = require('express');
const app = express();
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const Stream = require('node-rtsp-stream');

const PORT = process.env.PORT || 3000;
let nextWsPort = 9999;
const DATA_DIR = path.join(__dirname, 'data');
const RECORDINGS_DIR = path.join(__dirname, 'recordings');
const CAMERAS_FILE = path.join(DATA_DIR, 'cameras.json');
const RECORDING_START_HOUR = Number(process.env.RECORDING_START_HOUR || 9);
const RECORDING_END_HOUR = Number(process.env.RECORDING_END_HOUR || 19);
const RECORDING_RETENTION_DAYS = Number(process.env.RECORDING_RETENTION_DAYS || 7);
const SCHEDULE_CHECK_MS = Number(process.env.SCHEDULE_CHECK_MS || 60_000);
const SCHEDULED_RECORDING_ENABLED = process.env.SCHEDULED_RECORDING_ENABLED === 'true';
const RECORDING_DAYS = new Set(
    (process.env.RECORDING_DAYS || '1,2,3,4,5,6')
        .split(',')
        .map(day => Number(day.trim()))
        .filter(day => Number.isInteger(day))
);

// Ensure recordings directory exists
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

if (!fs.existsSync(RECORDINGS_DIR)) {
    fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
}

// Array to store active cameras and their streams/recordings
let cameras = [];

function serializeCamera(camera) {
    return {
        id: camera.id,
        name: camera.name,
        rtspUrl: camera.rtspUrl
    };
}

function saveCameras() {
    fs.writeFileSync(
        CAMERAS_FILE,
        JSON.stringify(cameras.map(serializeCamera), null, 2),
        'utf8'
    );
}

function loadSavedCameras() {
    if (!fs.existsSync(CAMERAS_FILE)) return [];

    try {
        const saved = JSON.parse(fs.readFileSync(CAMERAS_FILE, 'utf8'));
        if (!Array.isArray(saved)) return [];
        return saved.filter(camera => camera && camera.name && camera.rtspUrl);
    } catch (error) {
        console.error('Failed to read saved cameras:', error);
        return [];
    }
}

function startCameraStream({ id = Date.now().toString(), name, rtspUrl }) {
    const wsPort = nextWsPort++;

    console.log(`Starting stream [${name}] on wsPort: ${wsPort}`);
    const stream = new Stream({
        name: name,
        streamUrl: rtspUrl,
        wsPort: wsPort,
        ffmpegOptions: {
            '-stats': '',
            '-r': 30,
            // Removed '-an' to allow audio passthrough/transcoding to MP1
            '-acodec': 'mp2', // Explicitly use mp2 codec for JSMpeg compatibility
            '-ar': '44100', // Set audio sample rate
            '-b:a': '128k' // Set audio bitrate
        }
    });

    const newCamera = {
        id,
        name,
        rtspUrl,
        wsPort,
        stream,
        recordingProcess: null,
        recordingStartedBySchedule: false
    };

    cameras.push(newCamera);
    return newCamera;
}

function cameraResponse(camera) {
    return {
        id: camera.id,
        name: camera.name,
        rtspUrl: camera.rtspUrl,
        wsPort: camera.wsPort,
        isRecording: !!camera.recordingProcess
    };
}

function recordingFilename(camera) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    return `${camera.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_${timestamp}.mp4`;
}

function startRecording(camera, startedBySchedule = false) {
    if (camera.recordingProcess) return { started: false, filename: null };

    const filename = recordingFilename(camera);
    const filepath = path.join(RECORDINGS_DIR, filename);

    console.log(`Starting recording for [${camera.name}] -> ${filepath}`);

    // Spawn ffmpeg to transcode audio to AAC (since MP4 doesn't support PCMA) and copy video
    const ffmpegArgs = [
        '-y', // Overwrite output files
        '-rtsp_transport', 'tcp', // Use TCP for more reliable connection
        '-i', camera.rtspUrl,
        '-c:v', 'copy', // Copy video directly
        '-c:a', 'aac', // Transcode audio to AAC for MP4 compatibility
        '-b:a', '128k', // Audio bitrate
        '-f', 'mp4',
        filepath
    ];

    const proc = spawn('ffmpeg', ffmpegArgs);
    camera.recordingProcess = proc;
    camera.recordingStartedBySchedule = startedBySchedule;

    proc.stderr.on('data', (data) => {
        console.error(`[FFmpeg REC ${camera.name}]: ${data}`);
    });

    proc.on('close', (code) => {
        console.log(`Recording stopped for [${camera.name}] with code ${code}`);
        camera.recordingProcess = null;
        camera.recordingStartedBySchedule = false;
    });

    proc.on('error', (err) => {
        console.error(`Recording error for [${camera.name}]:`, err);
        camera.recordingProcess = null;
        camera.recordingStartedBySchedule = false;
    });

    return { started: true, filename };
}

function stopRecording(camera) {
    if (!camera.recordingProcess) return false;

    console.log(`Stopping recording for [${camera.name}]`);
    // Send SIGINT to gracefully terminate ffmpeg so the mp4 container is finalized correctly
    camera.recordingProcess.kill('SIGINT');
    camera.recordingProcess = null;
    camera.recordingStartedBySchedule = false;
    return true;
}

function shouldRecordNow(now = new Date()) {
    return (
        RECORDING_DAYS.has(now.getDay()) &&
        now.getHours() >= RECORDING_START_HOUR &&
        now.getHours() < RECORDING_END_HOUR
    );
}

function runRecordingSchedule() {
    const active = shouldRecordNow();

    cameras.forEach(camera => {
        if (active && !camera.recordingProcess) {
            startRecording(camera, true);
        }

        if (!active && camera.recordingProcess && camera.recordingStartedBySchedule) {
            stopRecording(camera);
        }
    });
}

function cleanupOldRecordings() {
    if (RECORDING_RETENTION_DAYS <= 0) return;

    const cutoff = Date.now() - RECORDING_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    const files = fs.readdirSync(RECORDINGS_DIR);

    files.forEach(file => {
        const filepath = path.join(RECORDINGS_DIR, file);
        const stat = fs.statSync(filepath);

        if (stat.isFile() && stat.mtimeMs < cutoff) {
            fs.unlinkSync(filepath);
            console.log(`Deleted old recording: ${filepath}`);
        }
    });
}

function shutdown() {
    console.log('Shutting down relay...');

    cameras.forEach(camera => {
        if (camera.recordingProcess) {
            stopRecording(camera);
        }

        if (camera.stream) {
            camera.stream.stop();
        }
    });

    setTimeout(() => process.exit(0), 1000);
}

// Serve static frontend files
app.use(express.static(path.join(__dirname, 'public')));
app.use('/recordings', express.static(RECORDINGS_DIR)); // So user can view/download
app.use(express.json());

// API: Get all cameras
app.get('/api/cameras', (req, res) => {
    const list = cameras.map(cameraResponse);
    res.json(list);
});

// API: Add a new camera
app.post('/api/cameras', (req, res) => {
    const { name, rtspUrl } = req.body;

    if (!rtspUrl || !name) {
        return res.status(400).json({ error: 'Name and RTSP URL are required' });
    }

    try {
        const newCamera = startCameraStream({ name, rtspUrl });
        saveCameras();
        runRecordingSchedule();

        res.status(201).json(cameraResponse(newCamera));
    } catch (error) {
        console.error('Error starting stream:', error);
        res.status(500).json({ error: 'Failed to start stream' });
    }
});

// API: Start Recording a camera
app.post('/api/cameras/:id/record/start', (req, res) => {
    const { id } = req.params;
    const camera = cameras.find(c => c.id === id);

    if (!camera) return res.status(404).json({ error: 'Camera not found' });
    if (camera.recordingProcess) return res.status(400).json({ error: 'Already recording' });

    const { filename } = startRecording(camera, false);
    res.json({ message: 'Recording started', filename });
});

// API: Stop Recording a camera
app.post('/api/cameras/:id/record/stop', (req, res) => {
    const { id } = req.params;
    const camera = cameras.find(c => c.id === id);

    if (!camera) return res.status(404).json({ error: 'Camera not found' });
    if (!camera.recordingProcess) return res.status(400).json({ error: 'Not currently recording' });

    stopRecording(camera);
    res.json({ message: 'Recording stopped' });
});

// API: Remove a camera
app.delete('/api/cameras/:id', (req, res) => {
    const { id } = req.params;
    const index = cameras.findIndex(c => c.id === id);

    if (index !== -1) {
        const camera = cameras[index];

        // Stop recording if active
        if (camera.recordingProcess) {
            camera.recordingProcess.kill('SIGINT');
        }

        // Stop live stream
        if (camera.stream) {
            camera.stream.stop();
        }

        cameras.splice(index, 1);
        saveCameras();
        res.json({ message: 'Camera removed successfully' });
    } else {
        res.status(404).json({ error: 'Camera not found' });
    }
});

loadSavedCameras().forEach(camera => {
    try {
        startCameraStream(camera);
    } catch (error) {
        console.error(`Failed to start saved camera [${camera.name}]:`, error);
    }
});

if (SCHEDULED_RECORDING_ENABLED) {
    runRecordingSchedule();
    cleanupOldRecordings();
    setInterval(runRecordingSchedule, SCHEDULE_CHECK_MS);
    setInterval(cleanupOldRecordings, 60 * 60 * 1000);
}

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
    if (SCHEDULED_RECORDING_ENABLED) {
        console.log(
            `Recording schedule: days=${Array.from(RECORDING_DAYS).join(',')} ` +
            `${RECORDING_START_HOUR}:00-${RECORDING_END_HOUR}:00, retention=${RECORDING_RETENTION_DAYS} days`
        );
    } else {
        console.log('Node scheduled recording disabled; Frigate owns recording/retention.');
    }
});

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
