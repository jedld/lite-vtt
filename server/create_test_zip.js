const AdmZip = require("adm-zip");
const fs = require("fs");
const path = require("path");

async function createTestZip() {
    console.log("Creating Test Zip...");

    // 1. Create a dummy asset package
    const zip = new AdmZip();
    const manifest = [
        {
            id: "TEST_IMPORT_1",
            name: "Test Import Asset",
            src: "/assets/tiles/test_import.png",
            width: 100,
            height: 100,
            tags: ["test", "import"]
        }
    ];

    zip.addFile("manifest.json", Buffer.from(JSON.stringify(manifest, null, 2)));

    // Add a dummy image
    zip.addFile("tiles/test_import.png", Buffer.from("fake image content"));

    const zipBuffer = zip.toBuffer();
    const zipPath = path.join(__dirname, "test_package.zip");
    fs.writeFileSync(zipPath, zipBuffer);
    console.log("Created test package:", zipPath);
}

createTestZip();
