const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { Client } = require('ssh2');
const dgram = require('dgram');
const net = require('net');
const ImageProcessor = require('./image_processor.js');

let mainWindow;

function ensureDirExists(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function getWritableLogosDir() {
  const isDev = !app.isPackaged;
  const logosDir = isDev
    ? path.join(__dirname, '..', 'assets', 'logos')
    : path.join(app.getPath('userData'), 'logos');

  ensureDirExists(logosDir);
  return logosDir;
}

function getReadOnlyLogoDirs() {
  if (!app.isPackaged) {
    return [];
  }

  const candidates = [
    path.join(process.resourcesPath, 'assets', 'logos'),
    path.join(process.resourcesPath, 'app', 'assets', 'logos'),
    path.join(__dirname, '..', 'assets', 'logos'),
    path.join(__dirname, 'assets', 'logos')
  ];

  const existing = [];
  for (const dirPath of candidates) {
    if (fs.existsSync(dirPath) && !existing.includes(dirPath)) {
      existing.push(dirPath);
    }
  }

  return existing;
}

function getAllLogoDirs() {
  const dirs = [getWritableLogosDir(), ...getReadOnlyLogoDirs()];
  return dirs.filter((dirPath, index) => dirs.indexOf(dirPath) === index);
}

function findLogoPath(filename) {
  for (const dirPath of getAllLogoDirs()) {
    const filePath = path.join(dirPath, filename);
    if (fs.existsSync(filePath)) {
      return filePath;
    }
  }

  return null;
}

function ensureLogoInWritableDir(filename) {
  const writableDir = getWritableLogosDir();
  const targetPath = path.join(writableDir, filename);

  if (fs.existsSync(targetPath)) {
    return targetPath;
  }

  const sourcePath = findLogoPath(filename);
  if (sourcePath && sourcePath !== targetPath) {
    try {
      fs.copyFileSync(sourcePath, targetPath);
      return targetPath;
    } catch (error) {
      console.warn(`Failed to copy logo to writable dir: ${error.message}`);
    }
  }

  return fs.existsSync(targetPath) ? targetPath : sourcePath;
}

function createWindow() {
  console.log('Creating main window...');
  console.log('__dirname:', __dirname);
  console.log('process.resourcesPath:', process.resourcesPath);
  
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 700,
    minWidth: 1000,
    minHeight: 600,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      enableRemoteModule: true
    },
    title: 'OpenCentauri Boot Logo Switcher',
    resizable: true,
    minimizable: true,
    maximizable: true,
    show: false // Don't show until ready
  });

  // Fix path for both dev and production
  const isDev = process.env.NODE_ENV === 'development';
  let htmlPath;
  
  if (isDev) {
    htmlPath = path.join(__dirname, 'index.html');
  } else {
    // In production, try multiple possible paths
    const possiblePaths = [
      path.join(__dirname, 'index.html'),
      path.join(process.resourcesPath, 'app', 'src', 'index.html'),
      path.join(__dirname, '..', 'src', 'index.html')
    ];
    
    htmlPath = possiblePaths.find(p => fs.existsSync(p)) || possiblePaths[0];
  }
  
  console.log('Loading HTML from:', htmlPath);
  console.log('HTML file exists:', fs.existsSync(htmlPath));
  
  mainWindow.loadFile(htmlPath).then(() => {
    console.log('HTML loaded successfully');
    mainWindow.show();
  }).catch((error) => {
    console.error('Failed to load HTML:', error);
    process.exit(1);
  });

  // Remove menu bar for cleaner look
  mainWindow.setMenuBarVisibility(false);

  // Open DevTools in development
  if (isDev) {
    mainWindow.webContents.openDevTools();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// SSH connection handler
ipcMain.handle('ssh-execute', async (event, logoName, connectionParams) => {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    
    conn.on('ready', () => {
      console.log('SSH Connection established');
      
      // Execute the swap command
      const command = `/bootlogos/swap.sh ${logoName}`;
      
      conn.exec(command, (err, stream) => {
        if (err) {
          conn.end();
          reject(new Error(`Command execution failed: ${err.message}`));
          return;
        }
        
        let output = '';
        let errorOutput = '';
        
        stream.on('close', (code, signal) => {
          console.log(`Command completed with code: ${code}`);
          
          if (code === 0) {
            // Command successful, now reboot
            conn.exec('reboot', (rebootErr, rebootStream) => {
              if (rebootErr) {
                conn.end();
                reject(new Error(`Reboot failed: ${rebootErr.message}`));
                return;
              }
              
              rebootStream.on('close', () => {
                conn.end();
                resolve({
                  success: true,
                  message: `Successfully switched to ${logoName} and rebooted printer`,
                  output: output
                });
              });
              
              rebootStream.on('data', (data) => {
                console.log('Reboot output:', data.toString());
              });
            });
          } else {
            conn.end();
            reject(new Error(`Command failed with code ${code}: ${errorOutput || output}`));
          }
        });
        
        stream.on('data', (data) => {
          output += data.toString();
          console.log('Command output:', data.toString());
        });
        
        stream.stderr.on('data', (data) => {
          errorOutput += data.toString();
          console.log('Command error:', data.toString());
        });
      });
    });
    
    conn.on('error', (err) => {
      console.error('SSH Connection error:', err);
      reject(new Error(`SSH connection failed: ${err.message}`));
    });
    
    // Connect to the printer using provided parameters
    conn.connect({
      host: connectionParams.host,
      username: connectionParams.username,
      password: connectionParams.password,
      port: 22,
      readyTimeout: 30000
    });
  });
});

// Get available logo files
ipcMain.handle('get-logos', async () => {
  try {
    const logoDirs = getAllLogoDirs();
    const logoMap = new Map();

    for (const logosDir of logoDirs) {
      if (!fs.existsSync(logosDir)) {
        continue;
      }

      const files = fs.readdirSync(logosDir);
      const logoFiles = files.filter(file => file.endsWith('.bmp'));

      for (const file of logoFiles) {
        const name = path.parse(file).name;
        if (!logoMap.has(name)) {
          logoMap.set(name, {
            name: name,
            filename: file,
            path: path.join(logosDir, file)
          });
        }
      }
    }

    return Array.from(logoMap.values());
  } catch (error) {
    console.error('Error reading logo files:', error);
    return [];
  }
});

// Show success/error dialogs
ipcMain.handle('show-dialog', async (event, type, title, message) => {
  const options = {
    type: type, // 'info', 'error', 'warning'
    title: title,
    message: message,
    buttons: ['OK']
  };
  
  return dialog.showMessageBox(mainWindow, options);
});

// Show confirmation dialog
ipcMain.handle('show-confirmation-dialog', async (event, options) => {
  return dialog.showMessageBox(mainWindow, options);
});

// Fast UDP/TCP scan for printers
ipcMain.handle('scan-for-printers', async () => {
  return new Promise(async (resolve) => {
    const startTime = Date.now();
    
    try {
      console.log('Starting UDP/TCP scan for active devices...');
      
      const commonIPs = getCommonPrinterIPs();
      console.log(`Scanning ${commonIPs.length} IPs with UDP/TCP...`);
      
      // Step 1: Quick UDP/TCP scan to find active devices
      const activeIPs = await scanForActiveDevices(commonIPs);
      console.log(`Found ${activeIPs.length} active devices, testing for OpenCentauri...`);
      
      // Step 2: Only test SSH on active devices
      const foundPrinters = [];
      if (activeIPs.length > 0) {
        const sshPromises = activeIPs.map(ip => testOpenCentauriSSH(ip));
        const sshResults = await Promise.allSettled(sshPromises);
        
        sshResults.forEach((result) => {
          if (result.status === 'fulfilled' && result.value) {
            foundPrinters.push(result.value);
          }
        });
      }
      
      const elapsed = Date.now() - startTime;
      console.log(`Scan complete in ${elapsed}ms. Found ${foundPrinters.length} OpenCentauri printers.`);
      
      resolve({
        success: true,
        printers: foundPrinters,
        scannedIPs: commonIPs.length,
        activeIPs: activeIPs.length,
        scanTime: elapsed
      });
      
    } catch (error) {
      console.error('Network scan error:', error);
      resolve({
        success: false,
        error: error.message,
        printers: []
      });
    }
  });
});

// Get common printer IPs (covers all private IP ranges)
function getCommonPrinterIPs() {
  const ips = [];
  
  // Common last octets to check (typical printer/router IPs)
  const commonLastOctets = [
    1, 2, 3, 4, 5, 10, 20, 50, 100, 101, 150, 191, 200, 254
  ];
  
  // 192.168.0.0/16 - Check common third octets (192.168.0.x through 192.168.255.x)
  // Focus on most common: 0, 1, 2, 10, 100, 254
  const common192ThirdOctets = [0, 1, 2, 10, 100, 254];
  for (const thirdOctet of common192ThirdOctets) {
    for (const lastOctet of commonLastOctets) {
      ips.push(`192.168.${thirdOctet}.${lastOctet}`);
    }
  }
  
  // 10.0.0.0/8 - Check common patterns (10.0.0.x, 10.0.1.x, 10.1.0.x, 10.10.10.x, etc.)
  const common10Patterns = [
    '10.0.0', '10.0.1', '10.1.0', '10.1.1', 
    '10.10.0', '10.10.10', '10.100.0', '10.254.0'
  ];
  for (const pattern of common10Patterns) {
    for (const lastOctet of commonLastOctets) {
      ips.push(`${pattern}.${lastOctet}`);
    }
  }
  
  // 172.16.0.0/12 - Check common subnets (172.16.x through 172.31.x)
  // Focus on most common: 16, 17, 18, 20, 24, 30, 31
  const common172SecondOctets = [16, 17, 18, 20, 24, 30, 31];
  for (const secondOctet of common172SecondOctets) {
    for (const lastOctet of commonLastOctets) {
      ips.push(`172.${secondOctet}.0.${lastOctet}`);
      // Also check 172.x.1.x pattern
      if (lastOctet <= 10) {
        ips.push(`172.${secondOctet}.1.${lastOctet}`);
      }
    }
  }
  
  return ips;
}

// Fast UDP/TCP scan to find active devices
async function scanForActiveDevices(ips) {
  return new Promise((resolve) => {
    const activeIPs = [];
    let completed = 0;
    
    if (ips.length === 0) {
      resolve([]);
      return;
    }
    
    // Scan each IP with TCP port 22 (SSH)
    ips.forEach(ip => {
      const socket = new net.Socket();
      
      const timeout = setTimeout(() => {
        socket.destroy();
        checkComplete();
      }, 500); // 500ms timeout per IP
      
      socket.setTimeout(500);
      
      socket.on('connect', () => {
        clearTimeout(timeout);
        socket.destroy();
        activeIPs.push(ip);
        console.log(`Active device found: ${ip}`);
        checkComplete();
      });
      
      socket.on('error', () => {
        clearTimeout(timeout);
        checkComplete();
      });
      
      socket.on('timeout', () => {
        clearTimeout(timeout);
        socket.destroy();
        checkComplete();
      });
      
      socket.connect(22, ip);
    });
    
    function checkComplete() {
      completed++;
      if (completed >= ips.length) {
        resolve(activeIPs);
      }
    }
  });
}

// Test if active device is OpenCentauri (fast SSH test)
async function testOpenCentauriSSH(ip) {
  return new Promise((resolve) => {
    const conn = new Client();
    
    const timeout = setTimeout(() => {
      conn.end();
      resolve(null);
    }, 2000); // 2 second timeout
    
    conn.on('ready', () => {
      clearTimeout(timeout);
      
      // Quick test for OpenCentauri
      conn.exec('test -f /bootlogos/swap.sh && echo "OK"', (err, stream) => {
        if (err) {
          conn.end();
          resolve(null);
          return;
        }
        
        let output = '';
        
        stream.on('close', (code) => {
          conn.end();
          
          if (code === 0 && output.trim() === 'OK') {
            resolve({
              ip: ip,
              hostname: `OpenCentauri-${ip.split('.').pop()}`,
              model: 'OpenCentauri Printer',
              status: 'Ready',
              isOpenCentauri: true
            });
          } else {
            resolve(null);
          }
        });
        
        stream.on('data', (data) => {
          output += data.toString();
        });
      });
    });
    
    conn.on('error', () => {
      clearTimeout(timeout);
      resolve(null);
    });
    
    conn.connect({
      host: ip,
      username: 'root',
      password: 'OpenCentauri',
      port: 22,
      readyTimeout: 1500
    });
  });
}

// Get additional printer information
async function getPrinterInfo(ip) {
  return new Promise((resolve) => {
    const conn = new Client();
    
    conn.on('ready', () => {
      // Try to get hostname and model info
      conn.exec('hostname 2>/dev/null || echo "Unknown"', (err, stream) => {
        if (err) {
          conn.end();
          resolve({ hostname: 'Unknown', model: 'OpenCentauri Printer' });
          return;
        }
        
        let hostname = '';
        
        stream.on('close', () => {
          conn.end();
          resolve({ 
            hostname: hostname.trim() || 'Unknown',
            model: 'OpenCentauri Printer'
          });
        });
        
        stream.on('data', (data) => {
          hostname += data.toString();
        });
      });
    });
    
    conn.on('error', () => {
      resolve({ hostname: 'Unknown', model: 'OpenCentauri Printer' });
    });
    
    conn.connect({
      host: ip,
      username: 'root',
      password: 'OpenCentauri',
      port: 22,
      readyTimeout: 2000
    });
  });
}

// Upload custom logo with automatic processing
ipcMain.handle('upload-custom-logo', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Custom Boot Logo',
    filters: [
      { name: 'All Images', extensions: ['bmp', 'png', 'jpg', 'jpeg', 'gif', 'webp'] },
      { name: 'Bitmap Images', extensions: ['bmp'] },
      { name: 'PNG Images', extensions: ['png'] },
      { name: 'JPEG Images', extensions: ['jpg', 'jpeg'] }
    ],
    properties: ['openFile']
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { success: false, message: 'No file selected' };
  }

  const selectedFile = result.filePaths[0];
  const fileName = path.parse(selectedFile).name;
  const destPath = path.join(getWritableLogosDir(), `${fileName}.bmp`);

  try {
    const processor = new ImageProcessor();
    
    // Validate the input image
    const validation = await processor.validateImage(selectedFile);
    if (!validation.valid) {
      return {
        success: false,
        message: `Invalid image file: ${validation.error}`
      };
    }

    let processingMessage = '';
    if (validation.needsResize) {
      processingMessage += `Resizing from ${validation.width}x${validation.height} to 480x272. `;
    }
    if (validation.needsConversion) {
      processingMessage += `Converting from ${validation.format} to BMP format. `;
    }

    // Process the image to meet OpenCentauri requirements
    const processResult = await processor.processImage(selectedFile, destPath);
    
    if (!processResult.success) {
      return {
        success: false,
        message: processResult.message
      };
    }
    
    return {
      success: true,
      message: `Logo "${fileName}" processed successfully. ${processingMessage}Final size: ${processResult.size} bytes.`,
      fileName: fileName,
      filePath: destPath,
      processed: validation.needsResize || validation.needsConversion
    };
  } catch (error) {
    return {
      success: false,
      message: `Failed to process logo: ${error.message}`
    };
  }
});

// Get available logos from printer
ipcMain.handle('get-printer-logos', async (event, connectionParams) => {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    
    conn.on('ready', () => {
      console.log('SSH Connection established to scan logos');
      
      conn.exec('ls -1 /bootlogos/*.bmp 2>/dev/null | xargs -n1 basename | sed "s/\\.bmp$//" | sort', (err, stream) => {
        if (err) {
          conn.end();
          reject(new Error(`Failed to list logos: ${err.message}`));
          return;
        }
        
        let output = '';
        
        stream.on('close', (code) => {
          conn.end();
          
          if (code === 0) {
            const logos = output.trim().split('\n').filter(line => line.length > 0);
            resolve({
              success: true,
              logos: logos
            });
          } else {
            resolve({
              success: true,
              logos: [] // No logos found, that's ok
            });
          }
        });
        
        stream.on('data', (data) => {
          output += data.toString();
        });
      });
    });

    conn.on('error', (err) => {
      reject(new Error(`SSH connection failed: ${err.message}`));
    });

    conn.connect({
      host: connectionParams.host,
      username: connectionParams.username,
      password: connectionParams.password,
      port: 22,
      readyTimeout: 30000
    });
  });
});

// Upload custom logo to printer (simplified)
ipcMain.handle('upload-logo-to-printer', async (event, logoFileName, connectionParams) => {
  return new Promise((resolve, reject) => {
    const logoFilename = `${logoFileName}.bmp`;
    const localPath = ensureLogoInWritableDir(logoFilename);

    if (!localPath || !fs.existsSync(localPath)) {
      reject(new Error(`Logo file not found: ${logoFilename}`));
      return;
    }

    // Check file size matches OpenCentauri requirement
    const stats = fs.statSync(localPath);
    if (stats.size !== 391734) {
      reject(new Error(`Invalid file size: ${stats.size} bytes (expected 391734 bytes)`));
      return;
    }

    const conn = new Client();
    
    conn.on('ready', () => {
      console.log('SSH Connection established for logo upload');
      
      conn.sftp((err, sftp) => {
        if (err) {
          conn.end();
          reject(new Error(`SFTP failed: ${err.message}`));
          return;
        }

        const remotePath = `/bootlogos/${logoFileName}.bmp`;
        
        sftp.fastPut(localPath, remotePath, (err) => {
          if (err) {
            conn.end();
            reject(new Error(`Logo upload failed: ${err.message}`));
            return;
          }

          sftp.end();
          conn.end();
          resolve({
            success: true,
            message: `Logo "${logoFileName}" uploaded successfully. Use existing swap.sh to apply it.`
          });
        });
      });
    });

    conn.on('error', (err) => {
      reject(new Error(`SSH connection failed: ${err.message}`));
    });

    conn.connect({
      host: connectionParams.host,
      username: connectionParams.username,
      password: connectionParams.password,
      port: 22,
      readyTimeout: 30000
    });
  });
});

// Sync logos - download missing ones from printer
ipcMain.handle('sync-logos-from-printer', async (event, connectionParams) => {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    
    conn.on('ready', () => {
      console.log('SSH Connection established for logo sync');
      
      conn.sftp((err, sftp) => {
        if (err) {
          conn.end();
          reject(new Error(`SFTP failed: ${err.message}`));
          return;
        }

        // List files in /bootlogos/ directory
        sftp.readdir('/bootlogos', async (err, files) => {
          if (err) {
            sftp.end();
            conn.end();
            reject(new Error(`Failed to read /bootlogos directory: ${err.message}`));
            return;
          }

          try {
            const logosDir = getWritableLogosDir();
            const localFiles = fs.existsSync(logosDir) ? fs.readdirSync(logosDir) : [];
            
            // Filter for BMP files on printer
            const remoteBmpFiles = files.filter(file => 
              file.filename.endsWith('.bmp') && 
              file.attrs.isFile()
            );

            const downloadPromises = [];
            const downloadedLogos = [];

            for (const remoteFile of remoteBmpFiles) {
              const localPath = path.join(logosDir, remoteFile.filename);
              
              // Download if not exists locally
              if (!localFiles.includes(remoteFile.filename)) {
                console.log(`Downloading missing logo: ${remoteFile.filename}`);
                
                const downloadPromise = new Promise((resolveDownload, rejectDownload) => {
                  const remotePath = `/bootlogos/${remoteFile.filename}`;
                  
                  sftp.fastGet(remotePath, localPath, (downloadErr) => {
                    if (downloadErr) {
                      console.error(`Failed to download ${remoteFile.filename}:`, downloadErr);
                      rejectDownload(downloadErr);
                    } else {
                      console.log(`Successfully downloaded: ${remoteFile.filename}`);
                      downloadedLogos.push(remoteFile.filename);
                      resolveDownload();
                    }
                  });
                });
                
                downloadPromises.push(downloadPromise);
              }
            }

            // Wait for all downloads to complete
            await Promise.allSettled(downloadPromises);
            
            sftp.end();
            conn.end();
            
            resolve({
              success: true,
              message: `Sync completed. Downloaded ${downloadedLogos.length} logos.`,
              downloadedLogos: downloadedLogos,
              totalRemoteLogos: remoteBmpFiles.length
            });

          } catch (error) {
            sftp.end();
            conn.end();
            reject(new Error(`Sync failed: ${error.message}`));
          }
        });
      });
    });

    conn.on('error', (err) => {
      reject(new Error(`SSH connection failed: ${err.message}`));
    });

    conn.connect({
      host: connectionParams.host,
      username: connectionParams.username,
      password: connectionParams.password,
      port: 22,
      readyTimeout: 30000
    });
  });
});

// Delete logo from printer
ipcMain.handle('delete-logo-from-printer', async (event, logoName, connectionParams) => {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    
    conn.on('ready', () => {
      console.log('SSH Connection established for logo deletion');
      
      const logoPath = `/bootlogos/${logoName}.bmp`;
      
      // First check if file exists, then delete it
      conn.exec(`test -f "${logoPath}" && rm "${logoPath}" && echo "DELETED" || echo "NOT_FOUND"`, (err, stream) => {
        if (err) {
          conn.end();
          reject(new Error(`Delete command failed: ${err.message}`));
          return;
        }
        
        let output = '';
        
        stream.on('close', (code) => {
          conn.end();
          
          if (code === 0) {
            if (output.trim() === 'DELETED') {
              // Also delete local file to keep in sync
              try {
                const localPath = path.join(getWritableLogosDir(), `${logoName}.bmp`);
                if (fs.existsSync(localPath)) {
                  fs.unlinkSync(localPath);
                  console.log(`Deleted local file: ${localPath}`);
                }
              } catch (localDeleteError) {
                console.warn(`Failed to delete local file: ${localDeleteError.message}`);
              }
              
              resolve({
                success: true,
                message: `Logo "${logoName}" deleted successfully from printer and local storage`
              });
            } else if (output.trim() === 'NOT_FOUND') {
              reject(new Error(`Logo file "${logoPath}" not found on printer`));
            } else {
              reject(new Error(`Unexpected response: ${output}`));
            }
          } else {
            reject(new Error(`Delete command failed with code ${code}`));
          }
        });
        
        stream.on('data', (data) => {
          output += data.toString();
          console.log('Delete output:', data.toString());
        });
        
        stream.stderr.on('data', (data) => {
          console.log('Delete error:', data.toString());
        });
      });
    });

    conn.on('error', (err) => {
      reject(new Error(`SSH connection failed: ${err.message}`));
    });

    conn.connect({
      host: connectionParams.host,
      username: connectionParams.username,
      password: connectionParams.password,
      port: 22,
      readyTimeout: 30000
    });
  });
});

// Helper function to execute commands in sequence
function executeCommandSequence(conn, commands, index, callback) {
  if (index >= commands.length) {
    callback(null);
    return;
  }

  conn.exec(commands[index], (err, stream) => {
    if (err) {
      callback(err);
      return;
    }

    stream.on('close', (code) => {
      if (code === 0) {
        executeCommandSequence(conn, commands, index + 1, callback);
      } else {
        callback(new Error(`Command failed with code ${code}: ${commands[index]}`));
      }
    });

    stream.on('data', (data) => {
      console.log(`Command output: ${data}`);
    });

    stream.stderr.on('data', (data) => {
      console.log(`Command error: ${data}`);
    });
  });
}