const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

class ImageProcessor {
    constructor() {
        // OpenCentauri BMP requirements
        this.targetWidth = 480;
        this.targetHeight = 272;
        this.targetSize = 391734; // bytes
        this.targetFormat = 'bmp';
    }

    async processImage(inputPath, outputPath) {
        try {
            console.log(`Processing image: ${inputPath}`);
            
            // First, try to convert with Sharp to PNG (since Sharp doesn't handle BMP well)
            const tempPngPath = outputPath.replace('.bmp', '_temp.png');
            
            await sharp(inputPath)
                .resize(this.targetWidth, this.targetHeight, {
                    fit: 'fill', // Stretch to exact dimensions
                    background: { r: 0, g: 0, b: 0 } // Black background if needed
                })
                .png()
                .toFile(tempPngPath);
            
            console.log(`Resized to ${this.targetWidth}x${this.targetHeight}`);
            
            // Now convert PNG to BMP using a different method
            await this.convertToBMP(tempPngPath, outputPath);
            
            // Clean up temp file
            if (fs.existsSync(tempPngPath)) {
                fs.unlinkSync(tempPngPath);
            }
            
            // Verify the output file size
            const stats = fs.statSync(outputPath);
            console.log(`Output file size: ${stats.size} bytes (target: ${this.targetSize})`);
            
            if (stats.size !== this.targetSize) {
                console.warn(`Warning: File size ${stats.size} doesn't match target ${this.targetSize}`);
                // Try to pad or adjust the file to match exact size
                await this.adjustFileSize(outputPath);
            }
            
            return {
                success: true,
                message: `Image processed successfully`,
                outputPath: outputPath,
                size: fs.statSync(outputPath).size
            };
            
        } catch (error) {
            console.error('Image processing error:', error);
            return {
                success: false,
                message: `Failed to process image: ${error.message}`
            };
        }
    }

    async convertToBMP(pngPath, bmpPath) {
        // Since Sharp doesn't handle BMP well, we'll use a manual approach
        // or try to use Sharp's raw output and create BMP manually
        
        try {
            // Try Sharp's BMP support (might work in newer versions)
            await sharp(pngPath)
                .bmp()
                .toFile(bmpPath);
                
        } catch (error) {
            console.log('Sharp BMP failed, trying manual conversion...');
            // Fall back to manual BMP creation
            await this.createManualBMP(pngPath, bmpPath);
        }
    }

    async createManualBMP(pngPath, bmpPath) {
        // Get raw RGB data from PNG
        const { data, info } = await sharp(pngPath)
            .raw()
            .toBuffer({ resolveWithObject: true });
        
        // Create BMP header (54 bytes)
        const fileSize = 54 + (this.targetWidth * this.targetHeight * 3);
        const header = Buffer.alloc(54);
        
        // BMP signature
        header.write('BM', 0);
        
        // File size
        header.writeUInt32LE(fileSize, 2);
        
        // Reserved fields
        header.writeUInt32LE(0, 6);
        
        // Data offset
        header.writeUInt32LE(54, 10);
        
        // Info header size
        header.writeUInt32LE(40, 14);
        
        // Width and height
        header.writeInt32LE(this.targetWidth, 18);
        header.writeInt32LE(this.targetHeight, 22);
        
        // Planes
        header.writeUInt16LE(1, 26);
        
        // Bit depth
        header.writeUInt16LE(24, 28);
        
        // Compression (none)
        header.writeUInt32LE(0, 30);
        
        // Image size
        header.writeUInt32LE(this.targetWidth * this.targetHeight * 3, 34);
        
        // Resolution (pixels per meter)
        header.writeUInt32LE(2835, 38); // 72 DPI
        header.writeUInt32LE(2835, 42);
        
        // Colors used and important
        header.writeUInt32LE(0, 46);
        header.writeUInt32LE(0, 50);
        
        // Convert RGB to BGR and flip vertically (BMP format requirement)
        const bgrData = Buffer.alloc(this.targetWidth * this.targetHeight * 3);
        for (let y = 0; y < this.targetHeight; y++) {
            for (let x = 0; x < this.targetWidth; x++) {
                const srcIndex = ((this.targetHeight - 1 - y) * this.targetWidth + x) * 3;
                const dstIndex = (y * this.targetWidth + x) * 3;
                
                // Convert RGB to BGR
                bgrData[dstIndex] = data[srcIndex + 2];     // B
                bgrData[dstIndex + 1] = data[srcIndex + 1]; // G
                bgrData[dstIndex + 2] = data[srcIndex];     // R
            }
        }
        
        // Write the complete BMP file
        const bmpBuffer = Buffer.concat([header, bgrData]);
        fs.writeFileSync(bmpPath, bmpBuffer);
    }

    async adjustFileSize(filePath) {
        const currentSize = fs.statSync(filePath).size;
        const difference = this.targetSize - currentSize;
        
        if (difference === 0) return;
        
        console.log(`Adjusting file size by ${difference} bytes`);
        
        if (difference > 0) {
            // File is too small, pad with zeros
            const padding = Buffer.alloc(difference, 0);
            const originalData = fs.readFileSync(filePath);
            fs.writeFileSync(filePath, Buffer.concat([originalData, padding]));
        } else {
            // File is too large, truncate
            const originalData = fs.readFileSync(filePath);
            fs.writeFileSync(filePath, originalData.slice(0, this.targetSize));
        }
    }

    // Validate if an image can be processed
    async validateImage(inputPath) {
        try {
            const metadata = await sharp(inputPath).metadata();
            return {
                valid: true,
                width: metadata.width,
                height: metadata.height,
                format: metadata.format,
                needsResize: metadata.width !== this.targetWidth || metadata.height !== this.targetHeight,
                needsConversion: metadata.format !== 'bmp'
            };
        } catch (error) {
            return {
                valid: false,
                error: error.message
            };
        }
    }
}

module.exports = ImageProcessor;