const localAudioFile = document.querySelector("#local-audio-file");
const localAudio = document.querySelector("#local-audio");
const localAudioStatus = document.querySelector("#local-audio-status");
const positionKey = "wendell-local-audio-position";
let audioUrl;
let audioFileKey;
let lastSavedSecond = -1;

function saveAudioPosition() {
  const second = Math.floor(localAudio.currentTime);
  if (!audioFileKey || !Number.isFinite(second) || second === lastSavedSecond) return;
  try {
    localStorage.setItem(positionKey, JSON.stringify({ file: audioFileKey, second }));
    lastSavedSecond = second;
  } catch {
    // Playback still works if browser storage is unavailable.
  }
}

localAudioFile.addEventListener("change", () => {
  const file = localAudioFile.files[0];
  if (!file) return;
  localAudio.pause();
  saveAudioPosition();
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioFileKey = JSON.stringify([file.name, file.size, file.lastModified]);
  lastSavedSecond = -1;
  audioUrl = URL.createObjectURL(file);
  localAudioStatus.textContent = "Loading your audio file…";
  localAudio.hidden = false;
  localAudio.src = audioUrl;
});

localAudio.addEventListener("loadedmetadata", () => {
  try {
    const saved = JSON.parse(localStorage.getItem(positionKey) || "null");
    if (saved?.file === audioFileKey && Number.isFinite(saved.second) &&
        saved.second > 0 && saved.second < localAudio.duration) {
      localAudio.currentTime = saved.second;
      lastSavedSecond = saved.second;
    }
  } catch {
    // Start at the beginning if the saved position is unavailable.
  }
  localAudioStatus.textContent = `${localAudioFile.files[0]?.name || "Audio"} is ready. Press Play to listen.`;
});

localAudio.addEventListener("error", () => {
  if (!audioUrl) return;
  localAudio.hidden = true;
  localAudioStatus.textContent = "This file could not be played. Choose another audio file.";
});
for (const event of ["timeupdate", "pause", "seeked"]) localAudio.addEventListener(event, saveAudioPosition);
window.addEventListener("pagehide", saveAudioPosition);
