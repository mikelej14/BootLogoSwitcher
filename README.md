# Boot Logo Switcher

A professional GUI application for managing boot logos on OpenCentauri 3D printers via SSH.

## Features

- 🎨 **Smart Image Processing** - Automatically converts any image format to OpenCentauri specs
- 🖼️ **Visual Logo Management** - Thumbnail grid of available logos
- 📡 **Configurable Connection** - Custom IP, username, and password fields
- 🔍 **Find Printer** - Scan the network to auto-discover OpenCentauri printers
- 🔄 **Dynamic Logo Sync** - Pulls available logos from the printer’s `/bootlogos/` directory
- 🚀 **One-Click Deployment** - Uses existing OpenCentauri `swap.sh` script
- 🌙 **Dark Theme** - Clean, modern dark interface
- ⚠️ **Confirmation Dialogs** - Warns before printer restart
- 📏 **Auto-Resize/Convert** - Any image → 480x272 BMP (391734 bytes)

## Project Structure

```
BootLogoSwitcher/
├── src/                    # Source code
│   ├── main.js            # Electron main process
│   ├── renderer.js        # Frontend logic
│   ├── index.html         # GUI interface
│   ├── styles.css         # Dark theme styling
│   └── image_processor.js # Smart image conversion
├── assets/
│   └── logos/             # Local BMP logo files
│       ├── gradient.bmp
│       ├── hackerinside.bmp
│       ├── lines1.bmp
│       ├── lines2.bmp
│       ├── lines3.bmp
│       └── official.bmp
├── scripts/               # Utility scripts
│   ├── original_swap.sh   # Reference OpenCentauri script
│   └── swap_generator.js  # Legacy script generator
├── package.json           # Project configuration
└── README.md             # This file
```

## Quick Start

1. **Launch Application:**
   ```bash
   npm install
   npm start
   ```

2. **Configure Connection:**
   - Enter your printer's IP address
   - Set username (default: root)
   - Set password (default: OpenCentauri)

3. **Add Custom Logos:**
   - Click "Add Custom Logo"
   - Select any image (PNG, JPG, BMP, etc.)
   - App automatically converts to OpenCentauri format

4. **Deploy Logo:**
   - Select logo from grid
   - Click "Deploy Selected Logo"
   - Confirm the restart warning
   - Printer reboots with new logo

## OpenCentauri Integration

**Built on OpenCentauri Foundation:**
- Uses existing `/bootlogos/swap.sh` script (no modifications needed)
- Uploads to `/bootlogos/` directory
- Maintains 480x272, 24-bit BMP, 391734 byte format
- Compatible with OpenCentauri firmware

**Smart Processing:**
- Converts any image format to exact OpenCentauri specs
- Handles resizing, format conversion, and size validation
- Ensures compatibility with existing boot logo system

## Requirements

- **Node.js** (for Electron)
- **Network access** to your printer
- **SSH enabled** on OpenCentauri firmware
- **Default credentials:** root/OpenCentauri (configurable)

## Troubleshooting

- **Packaged app logo storage**: In the packaged app, custom/synced logos are stored in the app's user data folder under `logos` (writable). If you reinstall or clear app data, you may need to re-sync from the printer.
- **Connection Failed**: Verify IP address and network connectivity
- **Authentication Failed**: Check SSH credentials
- **Upload Failed**: Ensure `/bootlogos/` directory exists on printer
- **Size Errors**: App auto-converts, but verify source image quality

## Building Executable

```bash
npm run build
```

Executable created in `dist/` folder for distribution.