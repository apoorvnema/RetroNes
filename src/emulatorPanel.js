const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

class RetroNesPanel {
  static currentPanel = undefined;
  static viewType = 'retroNes.emulatorDashboard';

  /**
   * @param {vscode.Uri} extensionUri
   * @param {vscode.ExtensionContext} context
   * @param {vscode.WebviewPanel} panel
   * @param {vscode.Uri} [initialRomUri]
   */
  constructor(extensionUri, context, panel, initialRomUri) {
    this._extensionUri = extensionUri;
    this._context = context;
    this._panel = panel;
    this._disposables = [];

    // Set the webview's initial html content
    this._update(initialRomUri);

    // Listen for when the panel is disposed
    this._panel.onDidDispose(() => this.dispose(), null, this._disposables);

    // Handle messages from the webview
    this._panel.webview.onDidReceiveMessage(
      async (message) => {
        switch (message.command) {
          case 'getLibrary':
            this._sendLibrary();
            break;
          case 'loadRom':
            this._loadRom(message.romId, message.romType, message.fsPath);
            break;
          case 'importRom':
            await this._importRom(message.fileName, message.base64Data);
            break;
          case 'deleteRom':
            await this._deleteRom(message.romId);
            break;
          case 'saveState':
            this._saveGameState(message.romId, message.stateData);
            break;
          case 'loadState':
            this._loadGameState(message.romId);
            break;
          case 'showInfo':
            vscode.window.showInformationMessage(message.text);
            break;
          case 'showError':
            vscode.window.showErrorMessage(message.text);
            break;
        }
      },
      null,
      this._disposables
    );
  }

  /**
   * @param {vscode.Uri} extensionUri
   * @param {vscode.ExtensionContext} context
   * @param {vscode.Uri} [romUri]
   */
  static createOrShow(extensionUri, context, romUri) {
    const column = vscode.window.activeTextEditor
      ? vscode.window.activeTextEditor.viewColumn
      : undefined;

    // If we already have a panel, show it.
    if (RetroNesPanel.currentPanel) {
      RetroNesPanel.currentPanel._panel.reveal(column);
      if (romUri) {
        // Load the new ROM into the existing panel
        RetroNesPanel.currentPanel._loadRomDirectly(romUri);
      }
      return;
    }

    // Otherwise, create a new panel.
    const panel = vscode.window.createWebviewPanel(
      RetroNesPanel.viewType,
      'RetroNES Console',
      column || vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true, // Keep emulator running in background if user switches tabs!
        localResourceRoots: [
          vscode.Uri.joinPath(extensionUri, 'webview'),
          vscode.Uri.joinPath(extensionUri, 'roms'),
          context.globalStorageUri
        ]
      }
    );

    RetroNesPanel.currentPanel = new RetroNesPanel(extensionUri, context, panel, romUri);
  }

  dispose() {
    RetroNesPanel.currentPanel = undefined;

    // Clean up our resources
    this._panel.dispose();

    while (this._disposables.length) {
      const x = this._disposables.pop();
      if (x) {
        x.dispose();
      }
    }
  }

  /**
   * @param {vscode.Uri} [initialRomUri]
   */
  _update(initialRomUri) {
    const webview = this._panel.webview;
    this._panel.webview.html = this._getHtmlForWebview(webview, initialRomUri);
  }

  /**
   * Loads a workspace ROM directly
   */
  async _loadRomDirectly(uri) {
    try {
      const data = await vscode.workspace.fs.readFile(uri);
      const base64 = Buffer.from(data).toString('base64');
      const fileName = path.basename(uri.fsPath);
      this._panel.webview.postMessage({
        command: 'playDirect',
        romName: fileName,
        base64Data: base64,
        fsPath: uri.fsPath
      });
    } catch (err) {
      vscode.window.showErrorMessage(`Failed to read ROM file: ${err.message}`);
    }
  }

  /**
   * Send the entire library catalog (built-in + custom imported) to the webview
   */
  _sendLibrary() {
    const library = {
      builtin: [
        { id: 'alter_ego', name: 'Alter Ego', type: 'builtin', fileName: 'Alter_Ego.nes' },
        { id: 'super_pakpak', name: 'Super PakPak', type: 'builtin', fileName: 'Super_PakPak.nes' }
      ],
      imported: []
    };

    // Load imported games list from globalState
    const importedList = this._context.globalState.get('imported_roms_catalog', []);
    library.imported = importedList;

    this._panel.webview.postMessage({
      command: 'libraryData',
      library: library
    });
  }

  /**
   * Load the selected ROM's binary data and post it to webview
   */
  async _loadRom(romId, romType, fsPath) {
    try {
      let data;
      let romName = '';

      if (romType === 'builtin') {
        const file = romId === 'alter_ego' ? 'Alter_Ego.nes' : 'Super_PakPak.nes';
        const uri = vscode.Uri.joinPath(this._extensionUri, 'roms', file);
        data = await vscode.workspace.fs.readFile(uri);
        romName = romId === 'alter_ego' ? 'Alter Ego' : 'Super PakPak';
      } else if (romType === 'imported') {
        // Load from global storage directory
        const storageUri = this._context.globalStorageUri;
        const uri = vscode.Uri.joinPath(storageUri, 'imported_roms', romId + '.nes');
        data = await vscode.workspace.fs.readFile(uri);
        const importedList = this._context.globalState.get('imported_roms_catalog', []);
        const found = importedList.find(x => x.id === romId);
        romName = found ? found.name : 'Unknown Game';
      } else if (romType === 'workspace') {
        // Load directly from workspace file path
        const uri = vscode.Uri.file(fsPath);
        data = await vscode.workspace.fs.readFile(uri);
        romName = path.basename(fsPath);
      }

      if (data) {
        const base64 = Buffer.from(data).toString('base64');
        this._panel.webview.postMessage({
          command: 'play',
          romId: romId,
          romType: romType,
          romName: romName,
          base64Data: base64,
          fsPath: fsPath || ''
        });
      }
    } catch (err) {
      vscode.window.showErrorMessage(`Failed to load ROM: ${err.message}`);
    }
  }

  /**
   * Save a base64 encoded ROM into context.globalStorageUri
   */
  async _importRom(fileName, base64Data) {
    try {
      const storageUri = this._context.globalStorageUri;

      // Make sure the globalStorageUri folder exists
      await vscode.workspace.fs.createDirectory(storageUri);
      
      const importedFolderUri = vscode.Uri.joinPath(storageUri, 'imported_roms');
      await vscode.workspace.fs.createDirectory(importedFolderUri);

      // Generate a unique ID
      const romId = 'rom_' + Date.now();
      const romFileUri = vscode.Uri.joinPath(importedFolderUri, romId + '.nes');

      // Write data
      const data = Buffer.from(base64Data, 'base64');
      await vscode.workspace.fs.writeFile(romFileUri, data);

      // Update catalog
      const importedList = this._context.globalState.get('imported_roms_catalog', []);
      const newGameName = fileName.replace(/\.nes$/i, '').replace(/_/g, ' ');
      importedList.push({
        id: romId,
        name: newGameName,
        type: 'imported',
        fileName: fileName,
        addedAt: new Date().toLocaleDateString()
      });
      await this._context.globalState.update('imported_roms_catalog', importedList);

      vscode.window.showInformationMessage(`Successfully imported "${newGameName}" to your RetroNES library!`);
      this._sendLibrary();
    } catch (err) {
      vscode.window.showErrorMessage(`Failed to import ROM: ${err.message}`);
    }
  }

  /**
   * Delete an imported ROM
   */
  async _deleteRom(romId) {
    try {
      const storageUri = this._context.globalStorageUri;
      const fileUri = vscode.Uri.joinPath(storageUri, 'imported_roms', romId + '.nes');
      
      // Delete file if exists
      await vscode.workspace.fs.delete(fileUri, { ignoreIfNotExists: true });

      // Update catalog
      let importedList = this._context.globalState.get('imported_roms_catalog', []);
      const found = importedList.find(x => x.id === romId);
      const name = found ? found.name : 'Game';
      importedList = importedList.filter(x => x.id !== romId);
      await this._context.globalState.update('imported_roms_catalog', importedList);

      // Also clean up save state
      await this._context.globalState.update(`save_state_${romId}`, undefined);

      vscode.window.showInformationMessage(`Deleted "${name}" from library.`);
      this._sendLibrary();
    } catch (err) {
      vscode.window.showErrorMessage(`Failed to delete ROM: ${err.message}`);
    }
  }

  /**
   * Save game state
   */
  async _saveGameState(romId, stateData) {
    try {
      await this._context.globalState.update(`save_state_${romId}`, stateData);
      this._panel.webview.postMessage({
        command: 'saveStateConfirmed',
        romId: romId
      });
    } catch (err) {
      vscode.window.showErrorMessage(`Failed to save state: ${err.message}`);
    }
  }

  /**
   * Load game state
   */
  async _loadGameState(romId) {
    try {
      const stateData = this._context.globalState.get(`save_state_${romId}`);
      if (!stateData) {
        this._panel.webview.postMessage({
          command: 'loadStateError',
          romId: romId,
          message: 'No save state found for this game.'
        });
        return;
      }
      this._panel.webview.postMessage({
        command: 'loadStateConfirmed',
        romId: romId,
        stateData: stateData
      });
    } catch (err) {
      vscode.window.showErrorMessage(`Failed to load state: ${err.message}`);
    }
  }

  /**
   * Get the webview's HTML by reading it from webview/index.html and replacing scripts
   */
  _getHtmlForWebview(webview, initialRomUri) {
    const indexPath = path.join(this._extensionUri.fsPath, 'webview', 'index.html');
    let html = fs.readFileSync(indexPath, 'utf8');

    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'webview', 'emulator.js'));
    const nostalgistUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'webview', 'nostalgist.js'));
    const stylesUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'webview', 'style.css'));

    html = html.replace('{{stylesUri}}', stylesUri.toString())
               .replace('{{nostalgistUri}}', nostalgistUri.toString())
               .replace('{{scriptUri}}', scriptUri.toString());

    if (initialRomUri) {
      html = html.replace('<body class="', `<body data-initial-rom="${initialRomUri.fsPath.replace(/"/g, '&quot;')}" class="`);
    }

    return html;
  }
}

module.exports = { RetroNesPanel };
