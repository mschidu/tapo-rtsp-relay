const setupPanel = document.getElementById('setupPanel');
const camerasGrid = document.getElementById('camerasGrid');
const emptyState = document.getElementById('emptyState');
const loadingOverlay = document.getElementById('loadingOverlay');

const showAddCameraBtn = document.getElementById('showAddCameraBtn');
const closeSetupBtn = document.getElementById('closeSetupBtn');
const addCameraBtn = document.getElementById('addCameraBtn');

const camNameInput = document.getElementById('camName');
const rtspUrlInput = document.getElementById('rtspUrl');
const cameraCardTemplate = document.getElementById('cameraCardTemplate');

// Dictionary to hold active JSMpeg players: { cameraId: playerInstance }
let players = {};

// Initialize Dashboard
async function initDashboard() {
    await fetchCameras();
}

// Fetch all cameras from backend and render them
async function fetchCameras() {
    try {
        const res = await fetch('/api/cameras');
        if (!res.ok) throw new Error('Failed to fetch cameras');
        const cameras = await res.json();

        renderCameras(cameras);
    } catch (e) {
        console.error(e);
    }
}

// Render the grid of cameras
function renderCameras(cameras) {
    // Clear current grid (except template)
    camerasGrid.innerHTML = '';

    if (cameras.length === 0) {
        emptyState.classList.remove('hidden');
        camerasGrid.classList.add('hidden');
        return;
    }

    emptyState.classList.add('hidden');
    camerasGrid.classList.remove('hidden');

    // Destroy old players
    Object.values(players).forEach(p => p.destroy());
    players = {};

    cameras.forEach(cam => {
        createCameraCard(cam);
    });
}

// Create a single camera card UI and start its player
function createCameraCard(camera) {
    // Clone template
    const clone = cameraCardTemplate.content.cloneNode(true);
    const cardDiv = clone.querySelector('.camera-card');
    const titleEl = clone.querySelector('.camera-title');
    const removeBtn = clone.querySelector('.remove-cam-btn');
    const canvasEl = clone.querySelector('.camera-canvas');

    // Select newly added template buttons
    const volumeBtn = clone.querySelector('.volume-btn');
    const recordBtn = clone.querySelector('.record-btn');
    const liveBadgeText = clone.querySelector('.live-badge .badge-text');

    cardDiv.dataset.id = camera.id;
    titleEl.textContent = camera.name;

    // Apply initial recording state if fetched from server
    if (camera.isRecording) {
        recordBtn.classList.add('is-recording');
        if (liveBadgeText) liveBadgeText.textContent = 'REC';
    }

    removeBtn.addEventListener('click', () => removeCamera(camera.id));

    camerasGrid.appendChild(clone);

    // Initialize player for this canvas
    const wsUrl = `ws://${window.location.hostname}:${camera.wsPort}`;
    let playerInstance = null;

    // Slight delay to ensure websocket server is ready if newly spawned
    setTimeout(() => {
        playerInstance = new JSMpeg.Player(wsUrl, {
            canvas: canvasEl,
            videoBufferSize: 1024 * 1024,
            audio: true, // Audio enabled from backend
            responsive: true,
            onPlay: () => {
                // By default the browser will not allow unmuted audio autoplay,
                // so we set volume to 0 manually until user clicks unmute.
                playerInstance.volume = 0;
            }
        });
        players[camera.id] = playerInstance;
    }, 1000);

    // Audio Mute/Unmute Toggle
    if (volumeBtn) {
        volumeBtn.addEventListener('click', () => {
            if (!playerInstance) return;

            if (volumeBtn.classList.contains('is-unmuted')) {
                // Mute
                playerInstance.volume = 0;
                volumeBtn.classList.remove('is-unmuted');
            } else {
                // Unmute
                // Must happen inside a user interaction
                if (playerInstance.audioOut) playerInstance.audioOut.unlock();
                playerInstance.volume = 1;
                volumeBtn.classList.add('is-unmuted');
            }
        });
    }

    // Record Start/Stop Toggle
    if (recordBtn) {
        recordBtn.addEventListener('click', async () => {
            const isRecording = recordBtn.classList.contains('is-recording');
            const endpoint = isRecording ? `/api/cameras/${camera.id}/record/stop` : `/api/cameras/${camera.id}/record/start`;

            recordBtn.disabled = true; // prevent spam logic

            try {
                const res = await fetch(endpoint, { method: 'POST' });
                if (!res.ok) {
                    const err = await res.json();
                    throw new Error(err.error || 'Failed to toggle recording');
                }

                if (isRecording) {
                    recordBtn.classList.remove('is-recording');
                    if (liveBadgeText) liveBadgeText.textContent = 'LIVE';
                    alert('Recording saved to /recordings folder successfully.');
                } else {
                    recordBtn.classList.add('is-recording');
                    if (liveBadgeText) liveBadgeText.textContent = 'REC';
                }
            } catch (e) {
                console.error(e);
                alert(e.message);
            } finally {
                recordBtn.disabled = false;
            }
        });
    }
}

// Add a new camera
async function addCamera() {
    const name = camNameInput.value.trim();
    const url = rtspUrlInput.value.trim();

    if (!name || !url) {
        alert('Please enter both a Name and RTSP URL.');
        return;
    }

    loadingOverlay.classList.remove('hidden');

    try {
        const response = await fetch('/api/cameras', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, rtspUrl: url })
        });

        if (!response.ok) {
            throw new Error('Failed to start stream on server.');
        }

        const newCam = await response.json();

        // Hide panel & clear inputs
        setupPanel.classList.add('hidden');
        camNameInput.value = '';
        rtspUrlInput.value = '';

        // Add to UI
        emptyState.classList.add('hidden');
        camerasGrid.classList.remove('hidden');
        createCameraCard(newCam);

    } catch (error) {
        console.error(error);
        alert('Error starting stream: ' + error.message);
    } finally {
        loadingOverlay.classList.add('hidden');
    }
}

// Remove a camera
async function removeCamera(id) {
    if (!confirm('Are you sure you want to remove this camera?')) return;

    try {
        await fetch(`/api/cameras/${id}`, { method: 'DELETE' });

        // Destroy player
        if (players[id]) {
            players[id].destroy();
            delete players[id];
        }

        // Remove from DOM
        const card = document.querySelector(`.camera-card[data-id="${id}"]`);
        if (card) card.remove();

        // Check if empty
        if (Object.keys(players).length === 0) {
            emptyState.classList.remove('hidden');
            camerasGrid.classList.add('hidden');
        }

    } catch (e) {
        console.error('Failed to remove camera', e);
        alert('Failed to remove camera');
    }
}

// Event Listeners
showAddCameraBtn.addEventListener('click', () => {
    setupPanel.classList.remove('hidden');
});

closeSetupBtn.addEventListener('click', () => {
    setupPanel.classList.add('hidden');
});

addCameraBtn.addEventListener('click', addCamera);

// Run on load
initDashboard();
