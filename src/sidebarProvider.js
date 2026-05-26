const vscode = require('vscode');
const path = require('path');

class SidebarProvider {
  /**
   * @param {vscode.ExtensionContext} context
   */
  constructor(context) {
    this.context = context;
    this._onDidChangeTreeData = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._onDidChangeTreeData.event;
  }

  refresh() {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element) {
    return element;
  }

  async getChildren(element) {
    if (!element) {
      // Root level categories
      return [
        new GameCategoryItem('Console Actions', vscode.TreeItemCollapsibleState.Expanded, 'actions'),
        new GameCategoryItem('Built-in Games', vscode.TreeItemCollapsibleState.Expanded, 'builtin'),
        new GameCategoryItem('My Imported Library', vscode.TreeItemCollapsibleState.Expanded, 'imported'),
        new GameCategoryItem('Workspace ROMs', vscode.TreeItemCollapsibleState.Collapsed, 'workspace')
      ];
    }

    if (element instanceof GameCategoryItem) {
      if (element.categoryType === 'actions') {
        return [
          new GameActionItem('Open Main Dashboard', 'retroNes.openEmulator', new vscode.ThemeIcon('play')),
          new GameActionItem('Refresh Sidebar', 'retroNes.sidebar.refresh', new vscode.ThemeIcon('refresh'))
        ];
      }

      if (element.categoryType === 'builtin') {
        return [
          new GameLaunchItem('Alter Ego', 'alter_ego', 'builtin', undefined, this.context.extensionUri),
          new GameLaunchItem('Super PakPak', 'super_pakpak', 'builtin', undefined, this.context.extensionUri)
        ];
      }

      if (element.categoryType === 'imported') {
        const importedList = this.context.globalState.get('imported_roms_catalog', []);
        if (importedList.length === 0) {
          return [new GameInfoItem('No imported games. Open dashboard to import!')];
        }
        return importedList.map(game => 
          new GameLaunchItem(game.name, game.id, 'imported', undefined, this.context.extensionUri)
        );
      }

      if (element.categoryType === 'workspace') {
        const uris = await vscode.workspace.findFiles('**/*.nes', '**/node_modules/**');
        if (uris.length === 0) {
          return [new GameInfoItem('No .nes files found in workspace.')];
        }
        return uris.map(uri => {
          const label = path.basename(uri.fsPath).replace(/\.nes$/i, '').replace(/_/g, ' ');
          return new GameLaunchItem(label, 'workspace_rom', 'workspace', uri.fsPath, this.context.extensionUri);
        });
      }
    }

    return [];
  }
}

class GameCategoryItem extends vscode.TreeItem {
  constructor(label, collapsibleState, categoryType) {
    super(label, collapsibleState);
    this.categoryType = categoryType;
    this.contextValue = 'category';
  }
}

class GameActionItem extends vscode.TreeItem {
  constructor(label, commandId, icon) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.iconPath = icon;
    this.command = {
      command: commandId,
      title: label
    };
  }
}

class GameInfoItem extends vscode.TreeItem {
  constructor(label) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.tooltip = label;
    this.contextValue = 'info';
  }
}

class GameLaunchItem extends vscode.TreeItem {
  constructor(label, romId, romType, fsPath, extensionUri) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.romId = romId;
    this.romType = romType;
    this.fsPath = fsPath;
    this.iconPath = vscode.Uri.joinPath(extensionUri, 'resources', 'icon.svg');
    this.contextValue = 'game';

    if (romType === 'workspace' && fsPath) {
      this.description = path.basename(fsPath);
      this.command = {
        command: 'retroNes.openEmulator',
        title: 'Launch Workspace Game',
        arguments: [romId, 'workspace', fsPath]
      };
    } else {
      this.description = romType === 'builtin' ? 'Homebrew' : 'Imported';
      this.command = {
        command: 'retroNes.openEmulator',
        title: 'Launch Game',
        arguments: [romId, romType, undefined]
      };
    }
  }
}

module.exports = { SidebarProvider };
