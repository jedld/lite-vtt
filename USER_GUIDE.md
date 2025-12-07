# Lite VTT User Guide

Welcome to Lite VTT! This guide will help you get started with the application, whether you are a player or a Game Master (GM).

## Table of Contents
1. [Getting Started](#getting-started)
2. [Player Guide](#player-guide)
    - [Navigation](#navigation)
    - [Interacting with Objects](#interacting-with-objects)
    - [Dice and Decks](#dice-and-decks)
3. [Game Master Guide](#game-master-guide)
    - [Asset Management](#asset-management)
    - [Building the Board](#building-the-board)
    - [Layers](#layers)
4. [Keyboard Shortcuts](#keyboard-shortcuts)

---

## Getting Started

### Account Creation
To use Lite VTT, you need to create an account.
1. Click **Sign Up** on the login screen.
2. Enter a username and password.
3. Once registered, log in with your credentials.

### Joining a Room
After logging in, you will see the **Room Selector**.
- **Join an existing room**: Click on a room name to join it.
- **Create a new room**: Enter a name for your new room and click **Create**.

---

## Player Guide

### Navigation
*   **Pan**: Right-click and drag anywhere on the board to move your view. Alternatively, hold `Space` and left-click drag.
*   **Zoom**: Use the mouse wheel to zoom in and out.

### Interacting with Objects
*   **Select**: Left-click on an object (token, card, etc.) to select it.
*   **Multi-Select**: Hold `Shift` and click multiple objects to select them all at once. You can also click and drag on empty space to box-select.
*   **Move**: Click and drag an object to move it.
*   **Rotate**: When an object is selected, use the rotation handle (sticking out from the selection box) to rotate it.

### Object Properties
When you select an object, the **Object Inspector** panel appears on the right. Here you can:
*   **Flip**: Click the **Flip** button to turn a card or token over (if it has a back side).
*   **Label**: Add a text label to the object (e.g., "HP: 20").
*   **Lock**: See if an object is locked (only GMs can usually lock/unlock).

### Dice and Decks
*   **Rolling Dice**: Select a die on the board. In the Inspector, click **Roll**.
*   **Drawing Cards**: Select a deck. In the Inspector, click **Draw** to pull the top card onto the board, or **To Hand** to draw it privately to your hand.
*   **Shuffling**: Select a deck and click **Shuffle** in the Inspector.

---

## Game Master Guide

As a GM, you have access to all player features plus powerful tools to create and manage the game.

### Asset Management
The **Asset Library** (left panel) is where you manage your images.
1.  **Upload**: Drag and drop images from your computer into the Asset Library, or use the **Upload** button.
2.  **Organize**: Use tags to categorize your assets (e.g., "monster", "terrain").
3.  **Asset Editor**: Right-click an asset and select **Edit** to open the Asset Editor.
    *   **Auto-Mask**: Automatically remove backgrounds from scanned minis.
    *   **Tiers**: Generate low/medium/high resolution versions for performance.
    *   **Pivot Point**: Adjust the anchor point (center of rotation) for the asset.

### Building the Board
1.  **Drag and Drop**: Drag assets from the library onto the board.
2.  **Layers**: Use the **Layers Panel** to organize objects.
    *   **Map Layer**: Place background maps and terrain here.
    *   **Object Layer**: Place furniture, doors, and other static items.
    *   **Token Layer**: Place character tokens and monsters here.
3.  **Locking**: Lock background maps so you don't accidentally move them while playing. Select the map, then click **Lock** in the Inspector.

### Layers
You can toggle the visibility of layers or reorder them in the **Layers Panel**.
*   **Eye Icon**: Toggle visibility for all players.
*   **Arrows**: Move layers up or down in the stack.

---

## Keyboard Shortcuts

| Action | Shortcut |
| :--- | :--- |
| **Delete Object** | `Delete` or `Backspace` |
| **Pan Board** | `Space` + Left Click Drag |
| **Multi-Select** | `Shift` + Click |
| **Copy/Duplicate** | `Ctrl` + `D` (if implemented) |
