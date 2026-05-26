const fs = require('fs');
const path = require('path');
const https = require('https');

const paths = {
  roms: path.join(__dirname, '..', 'roms'),
  webview: path.join(__dirname, '..', 'webview')
};

// Create dirs
Object.values(paths).forEach(dir => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

const downloads = [
  {
    url: 'https://unpkg.com/jsnes@2.1.0/dist/jsnes.min.js',
    dest: path.join(paths.webview, 'jsnes.min.js'),
    name: 'JSNES Library'
  },
  {
    url: 'https://raw.githubusercontent.com/OpenEmu/OpenEmu-Update/master/Homebrew/NES/Alter%20Ego/Alter_Ego.nes',
    dest: path.join(paths.roms, 'Alter_Ego.nes'),
    name: 'Alter Ego ROM'
  },
  {
    url: 'https://raw.githubusercontent.com/OpenEmu/OpenEmu-Update/master/Homebrew/NES/Super%20PakPak/superpakpak.nes',
    dest: path.join(paths.roms, 'Super_PakPak.nes'),
    name: 'Super PakPak ROM'
  }
];

function download(url, dest, name) {
  return new Promise((resolve, reject) => {
    console.log(`Downloading ${name} from ${url}...`);
    https.get(url, (response) => {
      if (response.statusCode === 301 || response.statusCode === 302) {
        // Handle redirect
        download(response.headers.location, dest, name).then(resolve).catch(reject);
        return;
      }
      if (response.statusCode !== 200) {
        reject(new Error(`Failed to download ${name}: HTTP ${response.statusCode}`));
        return;
      }
      const file = fs.createWriteStream(dest);
      response.pipe(file);
      file.on('finish', () => {
        file.close();
        console.log(`Successfully downloaded ${name} to ${dest}`);
        resolve();
      });
    }).on('error', (err) => {
      fs.unlink(dest, () => {});
      reject(err);
    });
  });
}

async function run() {
  for (const item of downloads) {
    try {
      await download(item.url, item.dest, item.name);
    } catch (err) {
      console.error(`Error downloading ${item.name}:`, err.message);
    }
  }
}

run();
