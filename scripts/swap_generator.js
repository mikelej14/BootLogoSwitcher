// Boot Logo Swap Script Generator for OpenCentauri
// This generates the swap.sh script dynamically based on available logos

const fs = require('fs');
const path = require('path');

class SwapScriptGenerator {
    constructor() {
        this.bootlogosPath = '/bootlogos';
        this.bootResourcePath = '/boot-resource';
        this.expectedFileSize = 391734; // OpenCentauri expects exact 391734 bytes
    }

    // Generate the swap.sh script with current available logos
    generateSwapScript(availableLogos) {
        const logoList = availableLogos.map(logo => `"${logo}"`).join(' ');
        
        const script = `#!/opt/bin/bash

# OpenCentauri Boot Logo Swap Script
# Enhanced version with dynamic logo list
# Available logos: ${availableLogos.join(', ')}

set -e

cd ${this.bootlogosPath}

FILE="$1"

# Available logos array for validation
AVAILABLE_LOGOS=(${logoList})

# Function to check if logo is in available list
is_logo_available() {
    local logo="$1"
    for available in "\${AVAILABLE_LOGOS[@]}"; do
        if [[ "$available" == "$logo" ]]; then
            return 0
        fi
    done
    return 1
}

# Check if logo name is provided
if [ -z "$FILE" ]; then
    echo "Usage: $0 <logo_name>"
    echo "Available logos:"
    printf '%s\\n' "\${AVAILABLE_LOGOS[@]}"
    exit 1
fi

# Check if logo is in available list
if ! is_logo_available "$FILE"; then
    echo "Error: Logo '$FILE' not available"
    echo "Available logos:"
    printf '%s\\n' "\${AVAILABLE_LOGOS[@]}"
    exit 1
fi

# Add .bmp extension if not present (matching OpenCentauri logic)
if [[ ! "$FILE" == "*.bmp" ]]
then
    FILE="$FILE.bmp"
fi

if [[ -f "$FILE" ]]
then
    echo "Applying bootlogo $FILE"
else
    echo "Failed to find $FILE in ${this.bootlogosPath}"
    exit 1
fi

# Check file size (OpenCentauri requirement)
file_size="$(wc -c < "$FILE")"

if [[ ! "$file_size" = "${this.expectedFileSize}" ]]
then
    echo "File size is incorrect: $file_size bytes (expected ${this.expectedFileSize} bytes)"
    exit 1
fi

# Apply the logo (matching OpenCentauri exactly)
mount -o remount,rw ${this.bootResourcePath}
cp "$FILE" ${this.bootResourcePath}/bootlogo.bmp
sync
echo "Done!"`;

        return script;
    }

    // Generate a script to list available logos
    generateListScript() {
        return `#!/bin/bash

# List available boot logos
BOOTLOGOS_DIR="${this.bootlogosPath}"

echo "Available boot logos:"
if [ -d "$BOOTLOGOS_DIR" ]; then
    ls -1 "$BOOTLOGOS_DIR"/*.bmp 2>/dev/null | xargs -n1 basename | sed 's/\\.bmp$//' | sort
else
    echo "Boot logos directory not found: $BOOTLOGOS_DIR"
    exit 1
fi

# Show current logo if available
MOUNT_POINT="${this.mountPoint}"
BOOT_PARTITION="${this.bootPartition}"

if mkdir -p "$MOUNT_POINT" && mount "$BOOT_PARTITION" "$MOUNT_POINT" 2>/dev/null; then
    if [ -f "$MOUNT_POINT/current_logo.txt" ]; then
        echo ""
        echo "Current logo: $(cat "$MOUNT_POINT/current_logo.txt")"
    fi
    umount "$MOUNT_POINT"
fi`;
    }

    // Generate installation script for new custom logos
    generateInstallScript() {
        return `#!/bin/bash

# Install new custom boot logo
BOOTLOGOS_DIR="${this.bootlogosPath}"
LOGO_FILE="$1"
LOGO_NAME="$2"

if [ -z "$LOGO_FILE" ] || [ -z "$LOGO_NAME" ]; then
    echo "Usage: $0 <logo_file.bmp> <logo_name>"
    exit 1
fi

if [ ! -f "$LOGO_FILE" ]; then
    echo "Error: Logo file $LOGO_FILE not found"
    exit 1
fi

# Create bootlogos directory if it doesn't exist
mkdir -p "$BOOTLOGOS_DIR"

# Copy the logo file
DEST_FILE="$BOOTLOGOS_DIR/\${LOGO_NAME}.bmp"
if cp "$LOGO_FILE" "$DEST_FILE"; then
    echo "Logo '$LOGO_NAME' installed successfully"
    echo "File: $DEST_FILE"
    
    # Update the swap script with new logo list
    echo "Updating swap script..."
    ${this.bootlogosPath}/update_swap.sh
    
    echo "Logo installation complete. You can now use: swap.sh $LOGO_NAME"
else
    echo "Error: Failed to install logo"
    exit 1
fi`;
    }

    // Generate update script that regenerates swap.sh when logos change
    generateUpdateScript() {
        return `#!/bin/bash

# Update swap.sh script with current available logos
BOOTLOGOS_DIR="${this.bootlogosPath}"
SWAP_SCRIPT="$BOOTLOGOS_DIR/swap.sh"

echo "Updating swap script with available logos..."

# Get list of available logos
LOGOS=()
if [ -d "$BOOTLOGOS_DIR" ]; then
    while IFS= read -r -d '' file; do
        basename_no_ext=$(basename "$file" .bmp)
        LOGOS+=("$basename_no_ext")
    done < <(find "$BOOTLOGOS_DIR" -name "*.bmp" -print0 | sort -z)
fi

if [ \${#LOGOS[@]} -eq 0 ]; then
    echo "No logo files found in $BOOTLOGOS_DIR"
    exit 1
fi

echo "Found \${#LOGOS[@]} logos: \${LOGOS[*]}"

# This would call back to our Node.js generator
# For now, we'll create a simple version
cat > "$SWAP_SCRIPT" << 'EOF'
${this.generateSwapScript(['placeholder'])}
EOF

# Replace placeholder with actual logos
LOGO_LIST=$(printf '"%s" ' "\${LOGOS[@]}")
sed -i "s/AVAILABLE_LOGOS=(\"placeholder\")/AVAILABLE_LOGOS=($LOGO_LIST)/" "$SWAP_SCRIPT"

chmod +x "$SWAP_SCRIPT"
echo "Swap script updated successfully"`;
    }

    // Save all scripts to files
    saveScripts(logoList, outputDir = './scripts') {
        if (!fs.existsSync(outputDir)) {
            fs.mkdirSync(outputDir, { recursive: true });
        }

        const scripts = {
            'swap.sh': this.generateSwapScript(logoList),
            'list_logos.sh': this.generateListScript(),
            'install_logo.sh': this.generateInstallScript(),
            'update_swap.sh': this.generateUpdateScript()
        };

        Object.entries(scripts).forEach(([filename, content]) => {
            const filepath = path.join(outputDir, filename);
            fs.writeFileSync(filepath, content, { mode: 0o755 });
            console.log(`Generated: ${filepath}`);
        });

        return scripts;
    }
}

module.exports = SwapScriptGenerator;