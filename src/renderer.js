const { ipcRenderer } = require('electron');

let selectedLogo = null;
let logos = [];

// DOM elements
const logoGrid = document.getElementById('logoGrid');
const selectedInfo = document.getElementById('selectedInfo');
const selectedImage = document.getElementById('selectedImage');
const selectedName = document.getElementById('selectedName');
const selectedCommand = document.getElementById('selectedCommand');
const executeBtn = document.getElementById('executeBtn');
const uploadBtn = document.getElementById('uploadBtn');
const connectBtn = document.getElementById('connectBtn');
const scanBtn = document.getElementById('scanBtn');
const toggleConnectionBtn = document.getElementById('toggleConnectionBtn');
const minimizeBtn = document.getElementById('minimizeBtn');
const printerList = document.getElementById('printerList');
const status = document.getElementById('status');
const loading = document.getElementById('loading');
const printerIPInput = document.getElementById('printerIP');
const usernameInput = document.getElementById('username');
const passwordInput = document.getElementById('password');
const connectionStatus = document.getElementById('connectionStatus');
const howItWorksBtn = document.getElementById('howItWorksBtn');
const howItWorksModal = document.getElementById('howItWorksModal');
const closeHowItWorks = document.getElementById('closeHowItWorks');
const okHowItWorks = document.getElementById('okHowItWorks');

let isConnected = false;
let foundPrinters = [];
let connectionCollapsed = false;

// Load saved connection settings
function loadConnectionSettings() {
    const saved = localStorage.getItem('opencentauri-connection');
    if (saved) {
        try {
            const settings = JSON.parse(saved);
            // Restore last successful IP address to avoid re-entry
            printerIPInput.value = settings.host || '';
            usernameInput.value = settings.username || 'root';
            passwordInput.value = settings.password || 'OpenCentauri';
            return settings;
        } catch (error) {
            console.error('Failed to load saved settings:', error);
        }
    }
    return null;
}

// Save connection settings
function saveConnectionSettings(settings) {
    try {
        localStorage.setItem('opencentauri-connection', JSON.stringify(settings));
    } catch (error) {
        console.error('Failed to save settings:', error);
    }
}

// Test connection to printer
async function testConnection() {
    try {
        const connectionParams = getConnectionParams();
        updateStatus('Testing connection to printer...', 'info');
        connectBtn.disabled = true;
        connectBtn.textContent = 'Connecting...';
        
        // Test connection by trying to get printer logos
        const result = await ipcRenderer.invoke('get-printer-logos', connectionParams);
        
        if (result.success) {
            isConnected = true;
            connectBtn.textContent = 'Connected ✓';
            connectBtn.classList.add('connected');
            updateConnectionStatus();
            
            // Save successful connection settings including IP for reuse
            const settingsToSave = { ...connectionParams };
            saveConnectionSettings(settingsToSave);
            
            // Collapse connection area after successful connection
            collapseConnectionArea();
            
            // Load logos after successful connection
            await loadLogosFromPrinter();
            
            return true;
        } else {
            throw new Error('No response from printer');
        }
    } catch (error) {
        isConnected = false;
        connectBtn.textContent = 'Connect to Printer';
        connectBtn.classList.remove('connected');
        connectBtn.disabled = false;
        
        updateStatus(`Connection failed: ${error.message}`, 'error');
        updateConnectionStatus();
        
        await ipcRenderer.invoke('show-dialog', 'error', 'Connection Failed', 
            `Could not connect to OpenCentauri printer:\n\n${error.message}\n\nPlease check:\n• IP address is correct\n• Printer is powered on\n• Network connectivity\n• SSH credentials`);
        
        return false;
    }
}

// Load logos from printer after connection
async function loadLogosFromPrinter() {
    try {
        updateStatus('Syncing logos from printer...', 'info');
        
        const connectionParams = getConnectionParams();
        const syncResult = await ipcRenderer.invoke('sync-logos-from-printer', connectionParams);
        
        if (syncResult.success) {
            if (syncResult.downloadedLogos.length > 0) {
                updateStatus(`Synced ${syncResult.downloadedLogos.length} new logos from printer`, 'success');
            } else {
                updateStatus('All logos already in sync', 'success');
            }
        }
        
        // Load from local files (which should include synced ones)
        logos = await ipcRenderer.invoke('get-logos');
        
        if (logos.length === 0) {
            updateStatus('No OpenCentauri boot logos found. Upload custom images first.', 'error');
            return;
        }
        
        renderLogos();
        updateStatus(`Loaded ${logos.length} OpenCentauri boot logos - Select one to deploy to your printer`, 'info');
        
    } catch (error) {
        console.error('Logo loading error:', error);
        updateStatus(`Error loading logos: ${error.message}`, 'error');
    }
}

// Initialize the application
async function init() {
    try {
        // Load saved connection settings
        const savedSettings = loadConnectionSettings();
        
        if (savedSettings) {
            updateStatus('Saved connection settings loaded. Click Connect to sync logos.', 'info');
            updateConnectionStatus();
        } else {
            updateStatus('Enter your OpenCentauri printer details and click Connect to get started.', 'info');
            updateConnectionStatus();
        }
        
        // Load any existing local logos
        logos = await ipcRenderer.invoke('get-logos');
        if (logos.length > 0) {
            renderLogos();
            updateStatus(`${logos.length} local logos available. Connect to printer to sync and deploy.`, 'info');
        }
        
    } catch (error) {
        console.error('Initialization error:', error);
        updateStatus(`Error initializing application: ${error.message}`, 'error');
    }
}

// Render logo options in the grid
function renderLogos() {
    logoGrid.innerHTML = '';
    
    logos.forEach((logo, index) => {
        const logoElement = document.createElement('div');
        logoElement.className = 'logo-option';
        logoElement.dataset.logoName = logo.name;
        logoElement.style.setProperty('--delay', `${index * 0.1}s`);
        
        logoElement.innerHTML = `
            <button class="delete-btn" title="Delete ${logo.name}" data-logo-name="${logo.name}"></button>
            <img src="${logo.path}" alt="${logo.name}" onerror="this.style.display='none'">
            <h3>${logo.name}</h3>
            <p>${logo.name}.bmp</p>
        `;
        
        // Add click handler for logo selection (but not on delete button)
        logoElement.addEventListener('click', (e) => {
            if (!e.target.classList.contains('delete-btn')) {
                selectLogo(logo);
            }
        });
        
        // Add delete button handler
        const deleteBtn = logoElement.querySelector('.delete-btn');
        deleteBtn.addEventListener('click', (e) => {
            e.stopPropagation(); // Prevent logo selection
            deleteLogo(logo);
        });
        
        logoGrid.appendChild(logoElement);
    });
}

// Handle logo selection
function selectLogo(logo) {
    selectedLogo = logo;
    
    // Update UI to show selection
    document.querySelectorAll('.logo-option').forEach(el => {
        el.classList.remove('selected');
    });
    
    document.querySelector(`[data-logo-name="${logo.name}"]`).classList.add('selected');
    
    // Show selected info
    selectedImage.src = logo.path;
    selectedName.textContent = logo.name;
    selectedCommand.textContent = logo.name;
    selectedInfo.style.display = 'block';
    
    // Enable execute button
    executeBtn.disabled = false;
    
        updateStatus(`Selected: ${logo.name} - Ready to deploy to your OpenCentauri printer!`, 'success');
}

// Validate IP address format
function isValidIP(ip) {
    const ipRegex = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
    return ipRegex.test(ip);
}

// Get connection parameters from inputs
function getConnectionParams() {
    const host = printerIPInput.value.trim();
    const username = usernameInput.value.trim();
    const password = passwordInput.value;
    
    if (!host || !username || !password) {
        throw new Error('Please fill in all connection fields');
    }
    
    if (!isValidIP(host)) {
        throw new Error('Please enter a valid IP address (e.g., 192.168.0.191)');
    }
    
    return { host, username, password };
}

// Update connection status display
function updateConnectionStatus() {
    const host = printerIPInput.value.trim();
    const username = usernameInput.value.trim();
    
    if (isConnected) {
        connectionStatus.textContent = `Connected to ${username}@${host}`;
        connectionStatus.style.background = '#0f172a';
        connectionStatus.style.color = '#10b981';
        connectionStatus.style.borderColor = '#10b981';
    } else if (host && username && isValidIP(host)) {
        connectionStatus.textContent = `Ready to connect to ${username}@${host}`;
        connectionStatus.style.background = '#0f172a';
        connectionStatus.style.color = '#87ceeb';
        connectionStatus.style.borderColor = '#87ceeb';
    } else {
        connectionStatus.textContent = 'Please enter valid connection details';
        connectionStatus.style.background = '#0f172a';
        connectionStatus.style.color = '#fca5a5';
        connectionStatus.style.borderColor = '#f87171';
    }
}

// Show confirmation dialog before executing
async function showConfirmationDialog(logoName, connectionParams) {
    const result = await ipcRenderer.invoke('show-confirmation-dialog', {
        type: 'warning',
        title: 'Deploy Boot Logo to OpenCentauri Printer',
        message: `Deploy "${logoName}" as the new boot logo?`,
        detail: `This action will:\n• Connect to OpenCentauri printer at ${connectionParams.username}@${connectionParams.host}\n• Execute /bootlogos/swap.sh ${logoName}\n• Restart the 3D printer with new boot logo\n\nThe printer will be unavailable during restart (30-60 seconds).`,
        buttons: ['Cancel', 'Deploy to Printer'],
        defaultId: 0,
        cancelId: 0
    });
    
    return result.response === 1; // Return true if "Deploy to Printer" was clicked
}

// Execute the logo swap
async function executeLogo() {
    if (!selectedLogo) {
        updateStatus('No logo selected!', 'error');
        return;
    }
    
    try {
        // Get and validate connection parameters
        const connectionParams = getConnectionParams();
        
        // Show confirmation dialog
        const confirmed = await showConfirmationDialog(selectedLogo.name, connectionParams);
        if (!confirmed) {
            updateStatus('Operation cancelled by user', 'info');
            return;
        }
        
        // Show loading
        loading.style.display = 'flex';
        executeBtn.disabled = true;
        updateStatus(`Connecting to ${connectionParams.username}@${connectionParams.host} via SSH...`, 'info');
        
        // Execute SSH command
        const result = await ipcRenderer.invoke('ssh-execute', selectedLogo.name, connectionParams);
        
        // Hide loading
        loading.style.display = 'none';
        
        if (result.success) {
            updateStatus(result.message, 'success');
            await ipcRenderer.invoke('show-dialog', 'info', 'Success!', 
                `Successfully switched boot logo to "${selectedLogo.name}" and rebooted the printer.\n\nThe printer is now restarting with the new boot logo.`);
        } else {
            throw new Error(result.message || 'Unknown error occurred');
        }
        
    } catch (error) {
        console.error('Execution error:', error);
        loading.style.display = 'none';
        executeBtn.disabled = false;
        
        const errorMessage = `Failed to switch logo: ${error.message}`;
        updateStatus(errorMessage, 'error');
        
        const connectionParams = getConnectionParams();
        await ipcRenderer.invoke('show-dialog', 'error', 'Error', 
            `${errorMessage}\n\nPlease check:\n• Network connection to ${connectionParams.host}\n• SSH credentials (${connectionParams.username}/${connectionParams.password})\n• Printer is powered on and accessible\n• /bootlogos/swap.sh exists on the printer`);
    }
}

// Update status message
function updateStatus(message, type = 'info') {
    status.textContent = message;
    status.className = `status ${type}`;
}

// Delete logo with confirmation
async function deleteLogo(logo) {
    try {
        // Get connection parameters
        const connectionParams = getConnectionParams();
        
        // Show confirmation dialog
        const confirmed = await showDeleteConfirmationDialog(logo.name, connectionParams);
        if (!confirmed) {
            updateStatus('Logo deletion cancelled', 'info');
            return;
        }
        
        updateStatus(`Deleting logo "${logo.name}"...`, 'info');
        
        // Delete from printer
        const result = await ipcRenderer.invoke('delete-logo-from-printer', logo.name, connectionParams);
        
        if (result.success) {
            updateStatus(`Logo "${logo.name}" deleted successfully`, 'success');
            
            // Refresh the logo grid
            await init();
            
            await ipcRenderer.invoke('show-dialog', 'info', 'Logo Deleted', 
                `Logo "${logo.name}" has been permanently deleted from the printer.`);
        } else {
            throw new Error(result.message);
        }
        
    } catch (error) {
        console.error('Delete error:', error);
        updateStatus(`Failed to delete logo: ${error.message}`, 'error');
        
        await ipcRenderer.invoke('show-dialog', 'error', 'Delete Failed', 
            `Failed to delete logo "${logo.name}": ${error.message}\n\nPlease check your connection and try again.`);
    }
}

// Show delete confirmation dialog
async function showDeleteConfirmationDialog(logoName, connectionParams) {
    const result = await ipcRenderer.invoke('show-confirmation-dialog', {
        type: 'warning',
        title: 'Confirm Logo Deletion',
        message: `Permanently delete logo "${logoName}"?`,
        detail: `This action will:\n• Connect to ${connectionParams.username}@${connectionParams.host}\n• Delete /bootlogos/${logoName}.bmp from the printer\n• Remove the logo from available options\n\nThis action cannot be undone.`,
        buttons: ['Cancel', 'Delete Logo'],
        defaultId: 0,
        cancelId: 0
    });
    
    return result.response === 1; // Return true if "Delete Logo" was clicked
}

// Upload custom logo
async function uploadCustomLogo() {
    try {
        updateStatus('Selecting custom logo file...', 'info');
        
        const result = await ipcRenderer.invoke('upload-custom-logo');
        
        if (result.success) {
            updateStatus(`${result.message} - Updating printer...`, 'info');
            
            // Get connection parameters
            const connectionParams = getConnectionParams();
            
            // Upload the new logo to printer
            await ipcRenderer.invoke('upload-logo-to-printer', result.fileName, connectionParams);
            
            // Refresh the logo grid
            await init();
            
            updateStatus(`Custom logo "${result.fileName}" added successfully!`, 'success');
            
            await ipcRenderer.invoke('show-dialog', 'info', 'Success!', 
                `Custom logo "${result.fileName}" has been uploaded to your printer.\n\nYou can now select it from the grid and deploy it using the existing swap.sh script.`);
                
        } else {
            updateStatus(result.message, 'error');
        }
        
    } catch (error) {
        console.error('Upload error:', error);
        updateStatus(`Failed to upload custom logo: ${error.message}`, 'error');
        
        await ipcRenderer.invoke('show-dialog', 'error', 'Upload Failed', 
            `Failed to upload custom logo: ${error.message}\n\nPlease check your connection and try again.`);
    }
}

// Scan for printers on network
async function scanForPrinters() {
    try {
        scanBtn.disabled = true;
        scanBtn.textContent = '🔍 Scanning Network...';
        
        // Show scanning progress
        printerList.innerHTML = `
            <div class="scanning-progress">
                <div class="scanning-spinner"></div>
                <span>Scanning network for OpenCentauri printers...</span>
            </div>
        `;
        printerList.style.display = 'block';
        
        updateStatus('Scanning network for OpenCentauri printers...', 'info');
        
        const result = await ipcRenderer.invoke('scan-for-printers');
        
        if (result.success) {
            foundPrinters = result.printers;
            
            if (foundPrinters.length > 0) {
                renderPrinterList();
                updateStatus(`Found ${foundPrinters.length} OpenCentauri printer(s) on network`, 'success');
            } else {
                printerList.innerHTML = `
                    <div style="padding: 20px; text-align: center; color: #94a3b8;">
                        No OpenCentauri printers found on network.<br>
                        <small>Scanned ${result.scannedIPs} IP addresses</small>
                    </div>
                `;
                updateStatus(`No printers found. Scanned ${result.scannedIPs} addresses. Try manual entry.`, 'info');
            }
        } else {
            throw new Error(result.error || 'Scan failed');
        }
        
    } catch (error) {
        console.error('Scan error:', error);
        printerList.innerHTML = `
            <div style="padding: 20px; text-align: center; color: #f87171;">
                Scan failed: ${error.message}
            </div>
        `;
        updateStatus(`Network scan failed: ${error.message}`, 'error');
    } finally {
        scanBtn.disabled = false;
        scanBtn.textContent = '🔍 Scan for Printers';
    }
}

// Render the list of found printers
function renderPrinterList() {
    printerList.innerHTML = foundPrinters.map(printer => `
        <div class="printer-item" data-ip="${printer.ip}">
            <div class="printer-info">
                <div class="printer-name">${printer.hostname} (${printer.model})</div>
                <div class="printer-details">${printer.ip}</div>
            </div>
            <div class="printer-status">${printer.status}</div>
        </div>
    `).join('');
    
    // Add click handlers for printer selection
    document.querySelectorAll('.printer-item').forEach(item => {
        item.addEventListener('click', () => selectPrinter(item.dataset.ip));
    });
}

// Select a printer from the list
function selectPrinter(ip) {
    const printer = foundPrinters.find(p => p.ip === ip);
    if (printer) {
        // Update input fields
        printerIPInput.value = printer.ip;
        usernameInput.value = 'root';
        passwordInput.value = 'OpenCentauri';
        
        // Update UI
        document.querySelectorAll('.printer-item').forEach(item => {
            item.classList.remove('selected');
        });
        document.querySelector(`[data-ip="${ip}"]`).classList.add('selected');
        
        updateConnectionStatus();
        updateStatus(`Selected ${printer.hostname} at ${printer.ip}. Click Connect to proceed.`, 'success');
    }
}

// Collapse/expand connection area
function collapseConnectionArea() {
    const connectionConfig = document.querySelector('.connection-config');
    connectionConfig.classList.add('collapsed');
    connectionCollapsed = true;
    toggleConnectionBtn.style.display = 'block';
    toggleConnectionBtn.textContent = '⚙️ Settings';
    minimizeBtn.style.display = 'none';
}

function expandConnectionArea() {
    const connectionConfig = document.querySelector('.connection-config');
    connectionConfig.classList.remove('collapsed');
    connectionCollapsed = false;
    toggleConnectionBtn.style.display = 'none';
    
    // Show minimize button if connected (so user can collapse it again)
    if (isConnected) {
        minimizeBtn.style.display = 'block';
    }
}

function toggleConnectionArea() {
    if (connectionCollapsed) {
        expandConnectionArea();
    } else if (isConnected) {
        collapseConnectionArea();
    }
}

// Show How it Works modal
function showHowItWorks() {
    howItWorksModal.style.display = 'block';
    document.body.style.overflow = 'hidden';
}

// Hide How it Works modal
function hideHowItWorks() {
    howItWorksModal.style.display = 'none';
    document.body.style.overflow = '';
}

// Event listeners
executeBtn.addEventListener('click', executeLogo);
uploadBtn.addEventListener('click', uploadCustomLogo);
connectBtn.addEventListener('click', testConnection);
scanBtn.addEventListener('click', scanForPrinters);
toggleConnectionBtn.addEventListener('click', toggleConnectionArea);
minimizeBtn.addEventListener('click', collapseConnectionArea);
howItWorksBtn.addEventListener('click', showHowItWorks);
closeHowItWorks.addEventListener('click', hideHowItWorks);
okHowItWorks.addEventListener('click', hideHowItWorks);

// Close modal when clicking outside of it
howItWorksModal.addEventListener('click', (e) => {
    if (e.target === howItWorksModal) {
        hideHowItWorks();
    }
});


// Connection input validation
printerIPInput.addEventListener('input', updateConnectionStatus);
usernameInput.addEventListener('input', updateConnectionStatus);
passwordInput.addEventListener('input', updateConnectionStatus);

// Keyboard shortcuts
document.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && selectedLogo && !executeBtn.disabled) {
        executeLogo();
    } else if (event.key === 'Escape') {
        // Close modal if open, otherwise clear selection
        if (howItWorksModal.style.display === 'block') {
            hideHowItWorks();
        } else {
            // Clear selection
            selectedLogo = null;
            document.querySelectorAll('.logo-option').forEach(el => {
                el.classList.remove('selected');
            });
            selectedInfo.style.display = 'none';
            executeBtn.disabled = true;
            updateStatus('Selection cleared. Choose a logo to continue...', 'info');
        }
    }
});

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    init();
    updateConnectionStatus(); // Initial status update
});

// Handle window focus for refreshing logos
window.addEventListener('focus', () => {
    // Refresh logos when window gains focus (in case files were added/removed)
    if (logos.length === 0) {
        init();
    }
});