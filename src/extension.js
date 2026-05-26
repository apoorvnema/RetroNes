const vscode = require('vscode');
const { RetroNesPanel } = require('./emulatorPanel');
const { NesEditorProvider } = require('./nesEditorProvider');
const { SidebarProvider } = require('./sidebarProvider');

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  console.log('RetroNES extension is now active!');

  // Register the standalone emulator dashboard command
  const openCmd = vscode.commands.registerCommand('retroNes.openEmulator', (romId, romType, fsPath) => {
    RetroNesPanel.createOrShow(context.extensionUri, context);
    if (romId) {
      RetroNesPanel.currentPanel._loadRom(romId, romType, fsPath);
    }
  });
  context.subscriptions.push(openCmd);

  // Register Custom Editor Provider
  const editorProvider = NesEditorProvider.register(context);
  context.subscriptions.push(editorProvider);

  // Register Sidebar Tree Provider
  const sidebarProvider = new SidebarProvider(context);
  const sidebarView = vscode.window.registerTreeDataProvider('retroNes.sidebar', sidebarProvider);
  context.subscriptions.push(sidebarView);

  // Register Sidebar Refresh Command
  const refreshCmd = vscode.commands.registerCommand('retroNes.sidebar.refresh', () => {
    sidebarProvider.refresh();
  });
  context.subscriptions.push(refreshCmd);
}

function deactivate() {}

module.exports = {
  activate,
  deactivate
};
