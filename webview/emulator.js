(function() {
  const vscode = acquireVsCodeApi();

  // --- AUDIO INTERCEPTOR FOR VOLUME CONTROL ---
  window.emulatorMasterGain = null;
  const OriginalAudioContext = window.AudioContext || window.webkitAudioContext;
  if (OriginalAudioContext) {
    const originalConnect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function(...args) {
      const dest = args[0];
      // When any audio node tries to connect to the speakers...
      if (dest && dest.constructor && dest.constructor.name === 'AudioDestinationNode') {
        const ctx = this.context;
        // Create a master gain node if we haven't already for this context
        if (!window.emulatorMasterGain || window.emulatorMasterGain.context !== ctx) {
          window.emulatorMasterGain = ctx.createGain();
          originalConnect.call(window.emulatorMasterGain, dest);
          const volSlider = document.getElementById('volumeSlider');
          window.emulatorMasterGain.gain.value = volSlider ? parseInt(volSlider.value) / 100 : 0.5;
        }
        // Reroute the connection through our master gain
        return originalConnect.call(this, window.emulatorMasterGain);
      }
      return originalConnect.apply(this, args);
    };
  }

  // Elements
  const canvas = document.getElementById('nes-canvas');
  
  // Disable image smoothing on the DOM level
  canvas.style.imageRendering = 'pixelated';
  
  const splashScreen = document.getElementById('splashScreen');
  const powerLed = document.getElementById('powerLed');
  const powerBtn = document.getElementById('powerBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const pauseBtnLabel = document.getElementById('pauseBtnLabel');
  const muteBtn = document.getElementById('muteBtn');
  const speakerIcon = document.getElementById('speakerIcon');
  const volumeSlider = document.getElementById('volumeSlider');
  const crtToggle = document.getElementById('crtToggle');
  const crtOverlay = document.getElementById('crtOverlay');
  const fullscreenToggle = document.getElementById('fullscreenToggle');
  const selectFileBtn = document.getElementById('selectFileBtn');
  const romFileInput = document.getElementById('romFileInput');
  
  // State management elements
  const stateControls = document.getElementById('stateControls');
  const saveSlotSelect = document.getElementById('saveSlotSelect');
  const saveStateBtn = document.getElementById('saveStateBtn');
  const loadStateBtn = document.getElementById('loadStateBtn');
  const stateStatusMsg = document.getElementById('stateStatusMsg');
  
  // Tabs and Library elements
  const tabButtons = document.querySelectorAll('.tab-btn');
  const tabPanes = document.querySelectorAll('.tab-pane');
  const librarySearch = document.getElementById('librarySearch');
  const importRomBtn = document.getElementById('importRomBtn');
  const libraryFileInput = document.getElementById('libraryFileInput');
  const builtinGamesGrid = document.getElementById('builtinGamesGrid');
  const importedGamesGrid = document.getElementById('importedGamesGrid');
  const emptyLibraryMsg = document.getElementById('emptyLibraryMsg');

  // Emulator Engine Variables
  let nes = null;
  let currentRomId = null;
  let currentRomType = null;
  let currentRomName = null;
  let currentFsPath = null;
  let isPaused = false;
  let libraryData = { builtin: [], imported: [] };

  // Initialize Library
  vscode.postMessage({ command: 'getLibrary' });

  // Check if there is an initial ROM to load
  const initialRom = document.body.getAttribute('data-initial-rom');
  if (initialRom) {
    // Open the workspace ROM directly
    vscode.postMessage({
      command: 'loadRom',
      romId: 'workspace_rom',
      romType: 'workspace',
      fsPath: initialRom
    });
  }

  // --- INITIALIZE EMULATOR ---
  async function initEmulator(base64Rom) {
    if (nes) {
      nes.exit();
      nes = null;
    }

    try {
      const romBuffer = base64ToUint8Array(base64Rom);

      // Create Nostalgist instance
      nes = await Nostalgist.launch({
        core: 'fceumm',
        rom: {
          fileName: (currentRomName || 'game') + '.nes',
          fileContent: romBuffer
        },
        element: canvas,
        style: { width: '100%', height: '100%', display: 'block', outline: 'none', border: 'none' },
        retroarchConfig: {
          aspect_ratio_index: 21, // 21 in RetroArch corresponds to "Stretched" (ignore aspect ratio)
          video_font_enable: false // Disable RetroArch's on-screen notifications to prevent design disruption
        },
        resolveCoreJs: () => 'https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.0/retroarch/fceumm_libretro.js',
        resolveCoreWasm: () => 'https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.0/retroarch/fceumm_libretro.wasm'
      });
      
      // Update UI elements
      splashScreen.style.opacity = '0';
      setTimeout(() => splashScreen.style.display = 'none', 500);
      powerLed.classList.add('active');
      pauseBtn.disabled = false;
      pauseBtnLabel.textContent = 'PAUSE';
      isPaused = false;
      stateControls.style.display = 'flex';
      
    } catch (err) {
      vscode.postMessage({ command: 'showError', text: 'Error loading ROM: ' + err.message });
      powerLed.classList.remove('active');
    }
  }

  function base64ToUint8Array(base64) {
    const binaryString = atob(base64);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
  }

  // --- HANDLE BACKEND COMMUNICATON ---
  window.addEventListener('message', event => {
    const message = event.data;
    
    switch (message.command) {
      case 'libraryData':
        libraryData = message.library;
        renderLibrary();
        break;
        
      case 'play':
        currentRomId = message.romId;
        currentRomType = message.romType;
        currentRomName = message.romName;
        currentFsPath = message.fsPath;
        initEmulator(message.base64Data);
        highlightActiveGame();
        break;
        
      case 'playDirect':
        currentRomId = 'workspace_rom';
        currentRomType = 'workspace';
        currentRomName = message.romName;
        currentFsPath = message.fsPath;
        initEmulator(message.base64Data);
        break;
        
      case 'saveStateConfirmed':
        showStateMessage('State saved successfully!', 'success');
        break;
        
      case 'loadStateConfirmed':
        if (nes) {
          try {
            const base64Data = message.stateData.split(',')[1];
            const u8 = base64ToUint8Array(base64Data);
            const blob = new Blob([u8], { type: "application/octet-stream" });
            nes.loadState(blob).then(() => {
              showStateMessage('State loaded!', 'success');
            }).catch(err => {
              showStateMessage('Load error: ' + err.message, 'error');
            });
          } catch (err) {
            showStateMessage('Data error: ' + err.message, 'error');
          }
        }
        break;
        
      case 'loadStateError':
        showStateMessage(message.message, 'error');
        break;
    }
  });

  // --- LIBRARY CONTROLLERS ---
  function renderLibrary(filterText = '') {
    const filter = filterText.toLowerCase();
    
    // Built-in classics
    builtinGamesGrid.innerHTML = '';
    libraryData.builtin.forEach(game => {
      if (game.name.toLowerCase().includes(filter)) {
        const card = createGameCard(game);
        builtinGamesGrid.appendChild(card);
      }
    });

    // Custom imported games
    importedGamesGrid.innerHTML = '';
    if (libraryData.imported.length === 0) {
      emptyLibraryMsg.style.display = 'block';
    } else {
      emptyLibraryMsg.style.display = 'none';
      libraryData.imported.forEach(game => {
        if (game.name.toLowerCase().includes(filter)) {
          const card = createGameCard(game);
          importedGamesGrid.appendChild(card);
        }
      });
    }

    highlightActiveGame();
  }

  function createGameCard(game) {
    const card = document.createElement('div');
    card.className = 'game-card';
    card.dataset.id = game.id;
    card.dataset.type = game.type;
    
    const info = document.createElement('div');
    info.className = 'game-info';
    
    const title = document.createElement('span');
    title.className = 'game-title';
    title.textContent = game.name;
    
    const meta = document.createElement('div');
    meta.className = 'game-meta';
    
    const badge = document.createElement('span');
    badge.className = `badge badge-${game.type}`;
    badge.textContent = game.type === 'builtin' ? 'BUILTIN' : 'IMPORTED';
    
    meta.appendChild(badge);
    if (game.addedAt) {
      const date = document.createElement('span');
      date.textContent = game.addedAt;
      meta.appendChild(date);
    }
    
    info.appendChild(title);
    info.appendChild(meta);
    card.appendChild(info);

    // Add Launch Listener on card click
    card.addEventListener('click', () => {
      vscode.postMessage({
        command: 'loadRom',
        romId: game.id,
        romType: game.type
      });
    });

    // Deletion for imported games
    if (game.type === 'imported') {
      const actions = document.createElement('div');
      actions.className = 'game-actions';
      
      const delBtn = document.createElement('button');
      delBtn.className = 'btn-delete';
      delBtn.title = 'Delete game from library';
      delBtn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z"/></svg>`;
      
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation(); // Avoid launching ROM on deletion click
        vscode.postMessage({
          command: 'deleteRom',
          romId: game.id
        });
      });
      
      actions.appendChild(delBtn);
      card.appendChild(actions);
    }

    return card;
  }

  function highlightActiveGame() {
    document.querySelectorAll('.game-card').forEach(card => {
      if (card.dataset.id === currentRomId) {
        card.classList.add('active');
      } else {
        card.classList.remove('active');
      }
    });
  }

  // Search input change
  librarySearch.addEventListener('input', (e) => {
    renderLibrary(e.target.value);
  });

  // --- FILE IMPORT / LOCAL READ BOILERPLATE ---
  function handleFileSelected(file, shouldImport) {
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = function(e) {
      const arrayBuffer = e.target.result;
      const base64 = arrayBufferToBase64(arrayBuffer);
      
      if (shouldImport) {
        // Send to backend to save persistently in globalStorage
        vscode.postMessage({
          command: 'importRom',
          fileName: file.name,
          base64Data: base64
        });
      } else {
        // Run instantly without importing
        currentRomId = 'workspace_rom';
        currentRomType = 'workspace';
        currentRomName = file.name.replace(/\.nes$/i, '');
        currentFsPath = null;
        initEmulator(base64);
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function arrayBufferToBase64(buffer) {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return window.btoa(binary);
  }

  // --- LISTENERS SYSTEM ---

  // Drag & drop ROM loading
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      if (file.name.toLowerCase().endsWith('.nes')) {
        // Drop acts as quick run (not library import)
        handleFileSelected(file, false);
      } else {
        vscode.postMessage({ command: 'showError', text: 'Please drop a valid .nes game file!' });
      }
    }
  });

  // Button files triggers
  selectFileBtn.addEventListener('click', () => romFileInput.click());
  romFileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
      handleFileSelected(e.target.files[0], false);
    }
  });

  importRomBtn.addEventListener('click', () => libraryFileInput.click());
  libraryFileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
      handleFileSelected(e.target.files[0], true);
    }
  });

  // Reset / Power Button
  powerBtn.addEventListener('click', async () => {
    if (nes && currentRomId) {
      await nes.restart();
      isPaused = false;
      pauseBtnLabel.textContent = 'PAUSE';
      vscode.postMessage({ command: 'showInfo', text: 'NES powered reset!' });
    }
  });

  // Pause Emulation
  pauseBtn.addEventListener('click', async () => {
    if (!nes) return;
    if (isPaused) {
      await nes.resume();
      pauseBtnLabel.textContent = 'PAUSE';
      isPaused = false;
    } else {
      await nes.pause();
      pauseBtnLabel.textContent = 'RESUME';
      isPaused = true;
    }
  });

  // Mute Audio Toggle
  muteBtn.addEventListener('click', () => {
    const isMuted = speakerIcon.getAttribute('data-muted') === 'true';
    if (isMuted) {
      speakerIcon.setAttribute('data-muted', 'false');
      speakerIcon.innerHTML = '&#128266;'; // Speaker icon
      volumeSlider.value = volumeSlider.getAttribute('data-prev-vol') || 50;
    } else {
      speakerIcon.setAttribute('data-muted', 'true');
      volumeSlider.setAttribute('data-prev-vol', volumeSlider.value);
      speakerIcon.innerHTML = '&#128263;'; // Mute icon
      volumeSlider.value = 0;
    }
    volumeSlider.dispatchEvent(new Event('input'));
  });

  // Volume Slider
  volumeSlider.addEventListener('input', (e) => {
    const vol = parseInt(e.target.value) / 100;
    if (window.emulatorMasterGain) {
      window.emulatorMasterGain.gain.value = vol;
    }
  });

  // CRT Scanlines Filter Toggle
  crtToggle.addEventListener('click', () => {
    crtOverlay.classList.toggle('scanlines');
    crtOverlay.classList.toggle('flicker');
  });

  // Fullscreen toggle on canvas container
  fullscreenToggle.addEventListener('click', () => {
    document.body.classList.toggle('fullscreen-mode');
  });

  // Listen for Escape key to exit pseudo-fullscreen
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('fullscreen-mode')) {
      document.body.classList.remove('fullscreen-mode');
    }
  });

  // Keyboard capture focus helper
  canvas.addEventListener('click', () => {
    canvas.focus();
  });

  // Save/Load States Buttons Click
  saveStateBtn.addEventListener('click', async () => {
    if (!nes || !currentRomId) return;
    const slot = saveSlotSelect.value;
    const saveId = `${currentRomId}_slot_${slot}`;
    
    try {
      const { state } = await nes.saveState();
      const reader = new FileReader();
      reader.onload = () => {
        vscode.postMessage({
          command: 'saveState',
          romId: saveId,
          stateData: reader.result
        });
      };
      reader.readAsDataURL(state);
    } catch (err) {
      showStateMessage('Save failed', 'error');
    }
  });

  loadStateBtn.addEventListener('click', () => {
    if (!nes || !currentRomId) return;
    const slot = saveSlotSelect.value;
    const saveId = `${currentRomId}_slot_${slot}`;
    vscode.postMessage({
      command: 'loadState',
      romId: saveId
    });
  });

  function showStateMessage(text, type) {
    stateStatusMsg.textContent = text;
    stateStatusMsg.className = `state-status-msg ${type}`;
    setTimeout(() => {
      stateStatusMsg.textContent = '';
    }, 3000);
  }

  // --- TABS SYSTEM CONTROLLERS ---
  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      tabButtons.forEach(b => b.classList.remove('active'));
      tabPanes.forEach(p => p.classList.remove('active'));
      
      btn.classList.add('active');
      const pane = document.getElementById(`tab-${btn.dataset.tab}`);
      if (pane) pane.classList.add('active');
    });
  });

  // Keyboard Controller Listeners are handled internally by Nostalgist
})();
