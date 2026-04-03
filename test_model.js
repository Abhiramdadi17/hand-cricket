const videoElement = document.querySelector('.input_video');
const cropCanvas = document.querySelector('.output_crop');
const cropCtx = cropCanvas.getContext('2d');
const predictionText = document.getElementById('prediction');
const statusText = document.getElementById('status');

let session = null;
const LABELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]; // From label_mapping.json

// 1. Initialize
async function initModel() {
    statusText.innerText = "Heuristics Model Ready! Initializing Camera...";
    startCamera();
}

// 2. Handle Processing Loop safely to drop frames if running behind
let processing = false;

async function onResults(results) {
    if (processing) return;
    processing = true;

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        // Just take the first detected hand for this isolated test
        const landmarks = results.multiHandLandmarks[0];
        const handedness = results.multiHandedness[0].label; // "Left" or "Right"
        
        // Find bounding box just to draw crop box if you want, but we can just clear it
        cropCtx.save();
        cropCtx.clearRect(0, 0, 640, 480);
        // mirror for easy viewing
        cropCtx.scale(-1, 1);
        cropCtx.translate(-640, 0);
        cropCtx.drawImage(results.image, 0, 0, 640, 480);
        
        drawConnectors(cropCtx, landmarks, HAND_CONNECTIONS, {color: '#00ffcc', lineWidth: 4});
        drawLandmarks(cropCtx, landmarks, {color: '#ffffff', lineWidth: 2});
        cropCtx.restore();
        
        const isIndexOpen = landmarks[8].y < landmarks[6].y ? 1 : 0;
        const isMiddleOpen = landmarks[12].y < landmarks[10].y ? 1 : 0;
        const isRingOpen = landmarks[16].y < landmarks[14].y ? 1 : 0;
        const isPinkyOpen = landmarks[20].y < landmarks[18].y ? 1 : 0;
        
        // Use geometry (tip distance to pinky base) to determine if thumb is extended, completely bypasses X/Y mirror flips!
        const tipDist = Math.hypot(landmarks[4].x - landmarks[17].x, landmarks[4].y - landmarks[17].y);
        const baseDist = Math.hypot(landmarks[3].x - landmarks[17].x, landmarks[3].y - landmarks[17].y);
        const isThumbOpen = tipDist > baseDist ? 1 : 0;

        let prediction = "Unknown";
        
        // ── Step 2: Special case — NUMBER 10
        const isSpiderMan10 = isIndexOpen && isPinkyOpen && !isThumbOpen && !isMiddleOpen && !isRingOpen;
        const isShaka10 = isThumbOpen && isPinkyOpen && !isIndexOpen && !isMiddleOpen && !isRingOpen;
        if (isSpiderMan10 || isShaka10) {
            prediction = 10;
        } 
        // ── Step 3: NUMBER 5 — all five fingers open
        else if (isThumbOpen && isIndexOpen && isMiddleOpen && isRingOpen && isPinkyOpen) {
            prediction = 5;
        } 
        else {
            const otherOpen = isIndexOpen + isMiddleOpen + isRingOpen + isPinkyOpen;
            
            // ── Step 4: NUMBERS 6, 7, 8, 9 — thumb + other fingers
            if (isThumbOpen) {
                prediction = 6 + otherOpen;
            } 
            // ── Step 5: NUMBERS 1–4 — no thumb, count open fingers
            else {
                if (otherOpen > 0) {
                    prediction = otherOpen;
                }
            }
        }

        predictionText.innerText = prediction;
        
    } else {
        cropCtx.clearRect(0, 0, 640, 480);
        predictionText.innerText = "Show Hand";
    }

    processing = false;
}

// 3. Start MediaPipe
function startCamera() {
    const hands = new Hands({locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`});
    hands.setOptions({
        maxNumHands: 1, // Focus on just 1 hand for isolation test
        modelComplexity: 1,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5
    });
    hands.onResults(onResults);

    const camera = new Camera(videoElement, {
        onFrame: async () => {
            await hands.send({image: videoElement});
        },
        width: 640,
        height: 480
    });
    
    camera.start().then(() => {
        statusText.innerText = "Camera Started! Point your hand at the screen.";
    });
}

// Let's go!
initModel();
