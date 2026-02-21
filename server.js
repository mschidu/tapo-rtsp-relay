const express = require('express');
const app = express();
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const Stream = require('node-rtsp-stream');

const PORT = process.env.PORT || 3000;
let nextWsPort = 9999;
const RECORDINGS_DIR = path.join(__dirname, 'recordings');

// Ensure recordings directory exists
if (!fs.existsSync(RECORDINGS_DIR)) {
    fs.mkdirSync(RECORDINGS_DIR);
}

// Array to store active cameras and their streams/recordings
let cameras = [];

// Serve static frontend files
app.use(express.static(path.join(__dirname, 'public')));
app.use('/recordings', express.static(RECORDINGS_DIR)); // So user can view/download
app.use(express.json());

// API: Get all cameras
app.get('/api/cameras', (req, res) => {
    const list = cameras.map(c => ({
        id: c.id,
        name: c.name,
        rtspUrl: c.rtspUrl,
        wsPort: c.wsPort,
        isRecording: !!c.recordingProcess
    }));
    res.json(list);
});

// API: Add a new camera
app.post('/api/cameras', (req, res) => {
    const { name, rtspUrl } = req.body;

    if (!rtspUrl || !name) {
        return res.status(400).json({ error: 'Name and RTSP URL are required' });
    }

    const id = Date.now().toString();
    const wsPort = nextWsPort++;

    try {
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

        // Initialize camera object
        const newCamera = {
            id,
            name,
            rtspUrl,
            wsPort,
            stream,
            recordingProcess: null
        };

        cameras.push(newCamera);

        res.status(201).json({
            id: newCamera.id,
            name: newCamera.name,
            rtspUrl: newCamera.rtspUrl,
            wsPort: newCamera.wsPort,
            isRecording: false
        });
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

    const filename = `${camera.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_${Date.now()}.mp4`;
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

    proc.stderr.on('data', (data) => {
        console.error(`[FFmpeg REC ${camera.name}]: ${data}`);
    });

    proc.on('close', (code) => {
        console.log(`Recording stopped for [${camera.name}] with code ${code}`);
        camera.recordingProcess = null;
    });

    proc.on('error', (err) => {
        console.error(`Recording error for [${camera.name}]:`, err);
        camera.recordingProcess = null;
    });

    res.json({ message: 'Recording started', filename });
});

// API: Stop Recording a camera
app.post('/api/cameras/:id/record/stop', (req, res) => {
    const { id } = req.params;
    const camera = cameras.find(c => c.id === id);

    if (!camera) return res.status(404).json({ error: 'Camera not found' });
    if (!camera.recordingProcess) return res.status(400).json({ error: 'Not currently recording' });

    console.log(`Stopping recording for [${camera.name}]`);
    // Send SIGINT to gracefully terminate ffmpeg so the mp4 container is finalized correctly
    camera.recordingProcess.kill('SIGINT');
    camera.recordingProcess = null;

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
        res.json({ message: 'Camera removed successfully' });
    } else {
        res.status(404).json({ error: 'Camera not found' });
    }
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
