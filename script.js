const videoElement = document.querySelector('.input_video');
const canvasElement = document.querySelector('.output_canvas');
const canvasCtx = canvasElement.getContext('2d');

const statusText = document.getElementById('status-text');
const countdownText = document.getElementById('countdown-text');
const playBtn = document.getElementById('play-btn');
const resetBtn = document.getElementById('reset-btn');

// Game State
let p1Score = 0; // Player 1
let p2Score = 0; // Player 2
// true = P1 batting, false = P2 batting
let p1Batting = true; 
let latestP1Throw = 0;
let latestP2Throw = 0;
let gameState = 'waiting'; // waiting, playing, gameover

// UI Elements
const p1RoleEl = document.getElementById('p1-role');
const p2RoleEl = document.getElementById('p2-role');
const p1ScoreEl = document.getElementById('p1-score');
const p2ScoreEl = document.getElementById('p2-score');
const p1ThrownEl = document.getElementById('p1-thrown');
const p2ThrownEl = document.getElementById('p2-thrown');
const matchLog = document.getElementById('match-log');

let myInferenceSession = null;
const LABELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]; // Map according to label_mapping.json

// No external model initialization needed for landmark-based model
async function initModel() {
    console.log("Using rule-based MediaPipe landmark model.");
}
initModel();

// Model Inference logic using landmarks
function predictHandGesture(landmarks, handedness) {
    // Index, Middle, Ring, Pinky
    const isIndexOpen = landmarks[8].y < landmarks[6].y ? 1 : 0;
    const isMiddleOpen = landmarks[12].y < landmarks[10].y ? 1 : 0;
    const isRingOpen = landmarks[16].y < landmarks[14].y ? 1 : 0;
    const isPinkyOpen = landmarks[20].y < landmarks[18].y ? 1 : 0;

    // Thumb
    // To cleanly bypass mirroring issues, we check if the thumb tip (4) is further from 
    // the pinky base (17) than the thumb lower joint (3) is. This geometrically means it's held out!
    const tipDist = Math.hypot(landmarks[4].x - landmarks[17].x, landmarks[4].y - landmarks[17].y);
    const baseDist = Math.hypot(landmarks[3].x - landmarks[17].x, landmarks[3].y - landmarks[17].y);
    const isThumbOpen = tipDist > baseDist ? 1 : 0;

    // ── Step 2: Special case — NUMBER 10 (Index+Pinky OR Thumb+Pinky, everything else closed)
    const isSpiderMan10 = isIndexOpen && isPinkyOpen && !isThumbOpen && !isMiddleOpen && !isRingOpen;
    const isShaka10 = isThumbOpen && isPinkyOpen && !isIndexOpen && !isMiddleOpen && !isRingOpen;
    if (isSpiderMan10 || isShaka10) {
        return 10;
    }

    // ── Step 3: NUMBER 5 — all five fingers open
    if (isThumbOpen && isIndexOpen && isMiddleOpen && isRingOpen && isPinkyOpen) {
        return 5;
    }

    const otherOpen = isIndexOpen + isMiddleOpen + isRingOpen + isPinkyOpen;

    // ── Step 4: NUMBERS 7, 8, 9 — thumb + other fingers
    if (isThumbOpen) {
        // Since we caught 5 and 10 above, other_open cleanly offsets from 6
        return 6 + otherOpen;
    }

    // ── Step 5: NUMBERS 1–4 — no thumb, count open fingers
    if (!isThumbOpen) {
        if (otherOpen === 0) {
            return "Unknown"; // fist / unrecognised
        }
        return otherOpen; // 1, 2, 3, or 4
    }

    return "Unknown";
}

let handsData = { p1: 0, p2: 0, visible: 0 };

let isProcessing = false;

async function onResults(results) {
    if (isProcessing) return; // Drop frame if already evaluating inference to avoid lag
    isProcessing = true;
    // Clear canvas
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    
    // Mirror the canvas ctx so that drawing aligns with the mirrored CSS
    canvasCtx.scale(-1, 1);
    canvasCtx.translate(-canvasElement.width, 0);

    // Draw video frame
    canvasCtx.drawImage(
        results.image, 0, 0, canvasElement.width, canvasElement.height);

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        handsData.visible = results.multiHandLandmarks.length;
        
        let detectedHands = [];
        
        for (let i = 0; i < results.multiHandLandmarks.length; i++) {
            const landmarks = results.multiHandLandmarks[i];
            
            // Draw landmarks
            drawConnectors(canvasCtx, landmarks, HAND_CONNECTIONS,
                           {color: '#10b981', lineWidth: 4}); // green
            drawLandmarks(canvasCtx, landmarks, {color: '#3b82f6', lineWidth: 2}); // blue
            
            const handedness = results.multiHandedness[i].label; // "Left" or "Right"
            let fingerCount = predictHandGesture(landmarks, handedness);
            if (fingerCount === "Unknown") fingerCount = 0; // Map Unknown to 0 for game logic
            
            // Average X coordinate of the wrist (index 0)
            const wristX = landmarks[0].x;
            detectedHands.push({ count: fingerCount, x: wristX, index: i });
        }
        
        if (detectedHands.length === 2) {
            detectedHands.sort((a, b) => b.x - a.x); // Descending X
            handsData.p1 = detectedHands[0].count; // Larger X
            handsData.p2 = detectedHands[1].count; // Smaller X
            
            // Un-mirror for text
            canvasCtx.save();
            canvasCtx.scale(-1, 1);
            canvasCtx.translate(-canvasElement.width, 0);
            
            // Draw text over hands. 
            // In un-mirrored context, P1 has larger raw X, so it should be on the left.
            canvasCtx.font = "bold 36px Outfit, sans-serif";
            canvasCtx.fillStyle = "white";
            canvasCtx.shadowColor = "black";
            canvasCtx.shadowOffsetX = 2;
            canvasCtx.shadowOffsetY = 2;
            canvasCtx.shadowBlur = 4;
            
            // P1
            let xPos1 = (1 - detectedHands[0].x) * canvasElement.width - 20;
            let yPos1 = results.multiHandLandmarks[detectedHands[0].index][0].y * canvasElement.height - 20;
            canvasCtx.fillText("P1: " + handsData.p1, xPos1, yPos1);
            
            // P2
            let xPos2 = (1 - detectedHands[1].x) * canvasElement.width - 20;
            let yPos2 = results.multiHandLandmarks[detectedHands[1].index][0].y * canvasElement.height - 20;
            canvasCtx.fillText("P2: " + handsData.p2, xPos2, yPos2);
            
            canvasCtx.restore();
            
            if (gameState === 'waiting') {
                statusText.innerText = "Hands Detected! Ready to play.";
                playBtn.disabled = false;
            }
        } else {
            if (gameState === 'waiting') {
                statusText.innerText = `Please show exactly 2 hands.`;
                playBtn.disabled = true;
            }
        }
    } else {
        handsData.visible = 0;
        if (gameState === 'waiting') {
            statusText.innerText = "Waiting for hands...";
            playBtn.disabled = true;
        }
    }
    canvasCtx.restore();
    isProcessing = false;
}

const hands = new Hands({locateFile: (file) => {
    return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
}});
hands.setOptions({
    maxNumHands: 2,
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
    statusText.innerText = "Starting Camera...";
}).catch(err => {
    statusText.innerText = "Camera access denied or error.";
    console.error(err);
});

function logAction(msg, type = '') {
    const li = document.createElement('li');
    li.textContent = msg;
    if (type) li.className = type;
    matchLog.prepend(li);
}

function updateRoles() {
    p1RoleEl.textContent = p1Batting ? "Batsman" : "Bowler";
    p1RoleEl.className = "role " + (p1Batting ? "batsman" : "bowler");
    
    p2RoleEl.textContent = !p1Batting ? "Batsman" : "Bowler";
    p2RoleEl.className = "role " + (!p1Batting ? "batsman" : "bowler");
}

function processTurn() {
    latestP1Throw = handsData.p1;
    latestP2Throw = handsData.p2;
    
    p1ThrownEl.textContent = latestP1Throw;
    p2ThrownEl.textContent = latestP2Throw;
    
    if (latestP1Throw === 0 && latestP2Throw === 0) {
        logAction("Both threw 0! Dot ball.");
        return;
    }
    
    let batsmanThrow = p1Batting ? latestP1Throw : latestP2Throw;
    let bowlerThrow = !p1Batting ? latestP1Throw : latestP2Throw;
    let batsmanName = p1Batting ? "Player 1" : "Player 2";
    
    if (batsmanThrow === bowlerThrow) {
        logAction(`${batsmanName} is OUT! Threw ${batsmanThrow} same as Bowler!`, "out");
        if (p1Batting) {
            p1Batting = false;
            logAction("Innings Break! Player 2 is now Batting.", "innings");
        } else {
            let winner = p1Score > p2Score ? "Player 1" : (p2Score > p1Score ? "Player 2" : "Match Tied!");
            logAction(`MATCH OVER! Winner: ${winner}`, "innings");
            gameState = 'gameover';
            playBtn.disabled = true;
            statusText.innerText = "Game Over. Reset to play again.";
        }
        updateRoles();
    } else {
        if (p1Batting) {
            p1Score += batsmanThrow;
            p1ScoreEl.textContent = p1Score;
        } else {
            p2Score += batsmanThrow;
            p2ScoreEl.textContent = p2Score;
        }
        logAction(`${batsmanName} scores ${batsmanThrow} run(s)!`, "runs");
    }
    
    if (!p1Batting && p2Score > p1Score && gameState !== 'gameover') {
        logAction("MATCH OVER! Player 2 wins by chasing the target!", "innings");
        gameState = 'gameover';
        playBtn.disabled = true;
        statusText.innerText = "Game Over. Reset to play again.";
    }
}

async function playRound() {
    if (handsData.visible !== 2) {
        logAction("Need exactly 2 hands to play a round!");
        return;
    }
    
    gameState = 'playing';
    playBtn.disabled = true;
    statusText.innerText = "";
    
    for (let i = 3; i > 0; i--) {
        countdownText.innerText = i;
        countdownText.style.opacity = 1;
        await new Promise(r => setTimeout(r, 600));
        countdownText.style.opacity = 0;
        await new Promise(r => setTimeout(r, 200));
    }
    
    countdownText.innerText = "THROW!";
    countdownText.style.opacity = 1;
    await new Promise(r => setTimeout(r, 500));
    countdownText.style.opacity = 0;
    
    // Read throw
    processTurn();
    
    if (gameState !== 'gameover') {
        gameState = 'waiting';
        playBtn.disabled = false;
    }
}

playBtn.addEventListener('click', playRound);
document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !playBtn.disabled && gameState === 'waiting') {
        e.preventDefault();
        playRound();
    }
});

resetBtn.addEventListener('click', () => {
    p1Score = 0;
    p2Score = 0;
    p1ScoreEl.textContent = "0";
    p2ScoreEl.textContent = "0";
    p1ThrownEl.textContent = "-";
    p2ThrownEl.textContent = "-";
    p1Batting = true;
    updateRoles();
    matchLog.innerHTML = "";
    logAction("Game Reset. Player 1 batting first.");
    gameState = 'waiting';
    playBtn.disabled = handsData.visible !== 2;
    statusText.innerText = handsData.visible === 2 ? "Hands Detected! Ready to play." : "Waiting for hands...";
});

logAction("Game Initialized. Player 1 batting first.");
