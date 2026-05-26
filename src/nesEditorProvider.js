const vscode = require('vscode');
const { RetroNesPanel } = require('./emulatorPanel');

class NesEditorProvider {
  /**
   * @param {vscode.ExtensionContext} context
   */
  constructor(context) {
    this.context = context;
  }

  static register(context) {
    const provider = new NesEditorProvider(context);
    const providerRegistration = vscode.window.registerCustomEditorProvider(
      'retroNes.emulator',
      provider,
      {
        webviewOptions: {
          retainContextWhenHidden: true
        },
        supportsMultipleEditorsPerDocument: false
      }
    );
    return providerRegistration;
  }

  /**
   * Called when our custom editor is opened.
   * @param {vscode.CustomDocument} document
   * @param {vscode.WebviewPanel} webviewPanel
   * @param {vscode.CancellationToken} token
   */
  async resolveCustomEditor(document, webviewPanel, token) {
    // Instantiate our RetroNesPanel using the panel provided by VS Code
    new RetroNesPanel(this.context.extensionUri, this.context, webviewPanel, document.uri);
  }
}

module.exports = { NesEditorProvider };
