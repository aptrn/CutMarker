// CutMarker - Creates Ableton Live markers from video cut timestamps
// Receives JSON file path from the Video Cut Marker webpage

inlets = 1;
outlets = 1;
autowatch = 1;

// Declare Max/MSP globals
declare const post: (...args: any[]) => void;
declare const outlet: (outlet: number, ...args: any[]) => void;
declare const jsarguments: any[];
declare const Max: any;

declare class LiveAPI {
  constructor(path?: string);
  constructor(callback?: Function, path?: string);
  path: string;
  id: number;
  get(property: string): any;
  set(property: string, value: any): void;
  call(method: string, ...args: any[]): any;
}

// Max file object for reading files
declare class File {
  constructor(path: string, access?: string, typelist?: string);
  isopen: boolean;
  eof: boolean;
  position: number;
  filename: string;
  filetype: string;
  foldername: string;
  open(path?: string): void;
  close(): void;
  readline(): string;
  readstring(count: number): string;
}

// Max Dict object for JSON handling
declare class Dict {
  constructor(name?: string);
  name: string;
  import_json(filename: string): boolean;
  export_json(filename: string): boolean;
  get(key: string): any;
  getkeys(): string[];
  parse(jsonString: string): void;
  stringify(): string;
}

// Max Task object for scheduling
declare class Task {
  constructor(fn: Function, obj?: any);
  schedule(delay: number): void;
  cancel(): void;
  repeat(times: number, interval: number): void;
}

interface CutMarker {
  index: number;
  frame: number;
  milliseconds: number;
  timecode: string;
}

interface CutMarkerData {
  video: {
    filename: string;
    frameRate: number;
    duration: {
      milliseconds: number;
      frames: number;
      timecode: string;
    };
  };
  markers: CutMarker[];
}

/**
 * Convert milliseconds to beats based on tempo
 * @param ms - time in milliseconds
 * @param tempo - tempo in BPM
 * @returns time in beats
 */
function msToBeats(ms: number, tempo: number): number {
  // beats = (seconds) * (beats per second)
  // beats = (ms / 1000) * (tempo / 60)
  return (ms / 1000) * (tempo / 60);
}

/**
 * Read JSON file from disk
 * @param filePath - path to the JSON file
 * @returns parsed JSON data or null on error
 */
function readJsonFile(filePath: string): CutMarkerData | null {
  const file = new File(filePath, "read", "JSON");

  if (!file.isopen) {
    post("Error: Could not open file: " + filePath + "\n");
    post("Make sure the path is correct and the file exists.\n");
    return null;
  }

  post("File opened successfully, reading content...\n");

  // Read entire file content - use readstring with large buffer
  let content = "";
  const chunkSize = 65536; // 64KB chunks

  while (!file.eof) {
    const chunk = file.readstring(chunkSize);
    if (chunk && chunk.length > 0) {
      content += chunk;
    } else {
      break; // No more content
    }
  }
  file.close();

  post("Read " + content.length + " characters from file.\n");

  if (content.length === 0) {
    post("Error: File appears to be empty\n");
    return null;
  }

  // Debug: show first and last part of content
  post("Content start: " + content.substring(0, 50) + "\n");
  post("Content end: ..." + content.substring(content.length - 50) + "\n");

  try {
    const parsed = JSON.parse(content);
    post("JSON parsed successfully!\n");
    return parsed;
  } catch (e: any) {
    post("Error: Invalid JSON in file\n");
    post("Parse error: " + (e.message || e) + "\n");
    return null;
  }
}

/**
 * Main function to process JSON string and create markers
 * @param jsonString - JSON string from the Video Cut Marker webpage
 */
function processMarkers(jsonString: string): void {
  let data: CutMarkerData;

  try {
    data = JSON.parse(jsonString);
  } catch (e) {
    post("Error: Invalid JSON input\n");
    return;
  }

  processMarkersFromData(data);
}

// Global variable set by Max when a message arrives
declare let messagename: string;

/**
 * Handle incoming messages
 * Expects a JSON string with marker data
 */
function anything(...args: any[]): void {
  // Combine all arguments into a single string (JSON might be split)
  const fullMessage = messagename + (args.length > 0 ? " " + args.join(" ") : "");

  processMarkers(fullMessage);
}

/**
 * Handle text input directly
 */
function text(jsonString: string): void {
  processMarkers(jsonString);
}

/**
 * Load and process a JSON file using File object
 * Usage: send "read <filepath>" to the js object
 * @param pathParts - path to the JSON file (can be multiple args if path has spaces)
 */
function read(...pathParts: string[]): void {
  // Join all arguments (in case path has spaces)
  let filePath = pathParts.join(" ");
  filePath = filePath.replace(/^["']|["']$/g, ""); // Remove quotes

  post("Loading file: " + filePath + "\n");

  const data = readJsonFile(filePath);
  if (data) {
    processMarkersFromData(data);
  }
}

/**
 * Test if a file can be opened (for debugging)
 * Usage: send "testfile <filepath>" to the js object
 */
function testfile(...pathParts: string[]): void {
  let filePath = pathParts.join(" ");
  filePath = filePath.replace(/^["']|["']$/g, "");

  post("Testing file: " + filePath + "\n");

  // Try with different access modes
  const modes = ["read", "r", ""];

  for (const mode of modes) {
    post("  Trying mode '" + mode + "'... ");
    try {
      const file = mode ? new File(filePath, mode) : new File(filePath);
      if (file.isopen) {
        post("SUCCESS! File is open.\n");
        post("  Filename: " + file.filename + "\n");
        post("  Folder: " + file.foldername + "\n");

        // Try to read first line
        const firstLine = file.readline();
        post("  First line: " + (firstLine ? firstLine.substring(0, 50) : "(empty)") + "\n");
        file.close();
        return;
      } else {
        post("failed (not open)\n");
      }
    } catch (e: any) {
      post("error: " + (e.message || e) + "\n");
    }
  }

  post("All modes failed. The file may not exist or the path is incorrect.\n");
}

/**
 * Load and process a JSON file using Max's Dict object (more reliable)
 * Usage: send "importjson <filepath>" to the js object
 * @param filePath - path to the JSON file
 */
function importjson(...pathParts: string[]): void {
  // Join all arguments (in case path has spaces)
  let filePath = pathParts.join(" ");

  // Try to normalize the path for Max
  // Max on Windows sometimes needs specific path formats
  post("Original path: " + filePath + "\n");

  // Remove quotes if present
  filePath = filePath.replace(/^["']|["']$/g, "");

  // Convert backslashes to forward slashes (Max prefers this)
  const normalizedPath = filePath.replace(/\\/g, "/");
  post("Normalized path: " + normalizedPath + "\n");

  try {
    const dict = new Dict("cutmarker_temp");

    // Try with normalized path first
    post("Attempting Dict import...\n");
    let success = dict.import_json(normalizedPath);

    if (!success) {
      // Try original path
      post("Normalized path failed, trying original...\n");
      success = dict.import_json(filePath);
    }

    if (!success) {
      post("Error: Dict failed to import JSON file\n");
      post("Please check:\n");
      post("  1. File exists at the specified path\n");
      post("  2. File is valid JSON (no syntax errors)\n");
      post("  3. File is saved with UTF-8 encoding\n");
      return;
    }

    post("Dict import successful!\n");

    // Extract data from dict
    const keys = dict.getkeys();
    post("Found keys: " + keys.join(", ") + "\n");

    const video = dict.get("video");
    const markers = dict.get("markers");

    if (!video || !markers) {
      post("Error: JSON missing 'video' or 'markers' keys\n");
      return;
    }

    // Build the data structure
    const data: CutMarkerData = {
      video: video,
      markers: markers
    };

    processMarkersFromData(data);
  } catch (e: any) {
    post("Error importing JSON: " + (e.message || e) + "\n");
  }
}

/**
 * Helper to get a value from LiveAPI (which returns arrays)
 */
function getLiveValue(api: LiveAPI, property: string): number {
  const result = api.get(property);
  // LiveAPI.get() returns an array, get the first element
  if (Array.isArray(result)) {
    return Number(result[0]) || 0;
  }
  return Number(result) || 0;
}

/**
 * Get the current number of cue points
 */
function getCuePointCount(song: LiveAPI): number {
  const cuePoints = song.get("cue_points");
  if (Array.isArray(cuePoints)) {
    // cue_points returns "id id id..." or array of ids
    // Count non-empty elements
    return cuePoints.filter((x: any) => x && x !== "").length;
  }
  return 0;
}

/**
 * Get all cue point times from the song
 */
function getAllCuePointTimes(song: LiveAPI): number[] {
  const times: number[] = [];
  const cuePoints = song.get("cue_points");

  if (!Array.isArray(cuePoints)) return times;

  // cue_points returns "id X" pairs like ["id", "123", "id", "456", ...]
  // We need to extract the numeric IDs
  for (let i = 0; i < cuePoints.length; i++) {
    const item = cuePoints[i];

    // Skip "id" string markers
    if (item === "id" || item === "" || item === null || item === undefined) continue;

    // Try to get numeric ID
    const numId = Number(item);
    if (isNaN(numId) || numId <= 0) continue;

    try {
      const cue = new LiveAPI();
      cue.id = numId;

      // Verify we have a valid object before getting time
      if (cue.id && cue.id > 0) {
        const timeResult = cue.get("time");
        if (Array.isArray(timeResult) && timeResult.length > 0) {
          const cueTime = Number(timeResult[0]);
          if (!isNaN(cueTime)) {
            times.push(cueTime);
          }
        }
      }
    } catch (e) {
      // Silently ignore - invalid cue point
    }
  }
  return times;
}

/**
 * Check if a cue point exists near a given position (within tolerance)
 */
function cueExistsNear(existingTimes: number[], position: number, tolerance: number): boolean {
  for (const time of existingTimes) {
    if (Math.abs(time - position) < tolerance) {
      return true;
    }
  }
  return false;
}

// Store marker data for deferred processing
let pendingMarkers: { position: number; index: number; timecode: string }[] = [];
let currentMarkerIndex = 0;
let markerSong: LiveAPI | null = null;
let existingCueTimes: number[] = [];
let createStats = { created: 0, skipped: 0, existing: 0 };

// Marker naming settings
let markerPrefix = "";  // Prefix for marker names (e.g., "Cut" -> "Cut 1", "Cut 2")
let markerNumberStart = 1;  // Starting number for markers

/**
 * Set the prefix for marker names
 * Usage: setprefix Cut  (markers will be "Cut 1", "Cut 2", etc. - always starting from 1)
 * Usage: setprefix      (markers will continue from existing numbers: "25", "26", etc.)
 * Usage: setprefix bang (same as empty - for Max button connections)
 */
function setprefix(...args: string[]): void {
  markerPrefix = args.join(" ").trim();

  // Treat "bang" as empty (for Max button connections)
  if (markerPrefix === "bang") {
    markerPrefix = "";
  }

  if (markerPrefix) {
    post("Marker prefix set to: \"" + markerPrefix + "\"\n");
    post("Markers will be named: \"" + markerPrefix + " 1\", \"" + markerPrefix + " 2\", etc. (always from 1)\n");
  } else {
    post("Marker prefix cleared.\n");
    post("Markers will continue from existing numbers (e.g., 25, 26, 27...)\n");
  }
}

/**
 * Find and return the cue point ID at a given position (within tolerance)
 */
function findCuePointAtPosition(song: LiveAPI, position: number, tolerance: number): number | null {
  const cuePoints = song.get("cue_points");

  if (!Array.isArray(cuePoints)) return null;

  for (let i = 0; i < cuePoints.length; i++) {
    const item = cuePoints[i];
    if (item === "id" || item === "" || item === null || item === undefined) continue;

    const numId = Number(item);
    if (isNaN(numId) || numId <= 0) continue;

    try {
      const cue = new LiveAPI();
      cue.id = numId;

      if (cue.id && cue.id > 0) {
        const timeResult = cue.get("time");
        if (Array.isArray(timeResult) && timeResult.length > 0) {
          const cueTime = Number(timeResult[0]);
          if (!isNaN(cueTime) && Math.abs(cueTime - position) < tolerance) {
            return numId;
          }
        }
      }
    } catch (e) {
      // Ignore
    }
  }
  return null;
}

/**
 * Set the name of a cue point by ID
 */
function setCuePointName(cueId: number, name: string): void {
  try {
    const cue = new LiveAPI();
    cue.id = cueId;
    if (cue.id && cue.id > 0) {
      cue.set("name", name);
    }
  } catch (e) {
    // Ignore errors
  }
}

/**
 * Get the highest existing marker number (for continuing numbering)
 */
function getHighestMarkerNumber(song: LiveAPI): number {
  let highest = 0;
  const cuePoints = song.get("cue_points");

  if (!Array.isArray(cuePoints)) return highest;

  for (let i = 0; i < cuePoints.length; i++) {
    const item = cuePoints[i];
    if (item === "id" || item === "" || item === null || item === undefined) continue;

    const numId = Number(item);
    if (isNaN(numId) || numId <= 0) continue;

    try {
      const cue = new LiveAPI();
      cue.id = numId;

      if (cue.id && cue.id > 0) {
        const nameResult = cue.get("name");
        if (Array.isArray(nameResult) && nameResult.length > 0) {
          const name = String(nameResult[0]);
          // Try to extract number from the name
          // Match patterns like "Cut 5", "5", "Marker 10", etc.
          const match = name.match(/(\d+)\s*$/);
          if (match) {
            const num = parseInt(match[1], 10);
            if (num > highest) {
              highest = num;
            }
          }
        }
      }
    } catch (e) {
      // Ignore
    }
  }
  return highest;
}

/**
 * Process the next marker in the queue (called via deferlow)
 */
function processNextMarker(): void {
  if (!markerSong || currentMarkerIndex >= pendingMarkers.length) {
    // Done processing
    post("=== Complete ===\n");
    post("Created: " + createStats.created + " markers\n");
    post("Skipped (outside loop): " + createStats.skipped + " markers\n");
    post("Skipped (already exists): " + createStats.existing + " markers\n");
    outlet(0, createStats.created);

    // Clean up
    pendingMarkers = [];
    currentMarkerIndex = 0;
    markerSong = null;
    existingCueTimes = [];
    return;
  }

  const marker = pendingMarkers[currentMarkerIndex];

  // Check if a cue point already exists near this position
  if (cueExistsNear(existingCueTimes, marker.position, 0.1)) {
    post("Marker #" + marker.index + " - cue already exists at " + marker.position.toFixed(2) + " beats\n");
    createStats.existing++;
    currentMarkerIndex++;
    // Use a small delay before next marker
    const task = new Task(processNextMarker);
    task.schedule(50); // 50ms delay
    return;
  }

  // Set the song time
  markerSong.set("current_song_time", marker.position);

  // Small delay to ensure time is set, then create cue
  const createTask = new Task(function () {
    if (!markerSong) return;

    // Create the cue point
    markerSong.call("set_or_delete_cue");

    // Generate marker name
    const markerNum = markerNumberStart + createStats.created;
    const markerName = markerPrefix ? (markerPrefix + " " + markerNum) : String(markerNum);

    // Find the newly created cue point and set its name
    // Small delay to ensure cue point is created
    const nameTask = new Task(function () {
      if (!markerSong) return;

      const cueId = findCuePointAtPosition(markerSong, marker.position, 0.5);
      if (cueId) {
        setCuePointName(cueId, markerName);
      }

      post("Created marker \"" + markerName + "\" at " + marker.timecode +
        " -> " + marker.position.toFixed(2) + " beats\n");
      createStats.created++;

      // Track this position so we don't create duplicates
      existingCueTimes.push(marker.position);

      currentMarkerIndex++;

      // Schedule next marker with delay
      const nextTask = new Task(processNextMarker);
      nextTask.schedule(100); // 100ms delay between markers
    });
    nameTask.schedule(50); // Small delay to ensure cue point exists
  });
  createTask.schedule(50); // 50ms delay after setting time
}

/**
 * Process markers from already-parsed data
 * @param data - parsed CutMarkerData object
 */
function processMarkersFromData(data: CutMarkerData): void {
  if (!data.markers || data.markers.length === 0) {
    post("No markers found in data\n");
    return;
  }

  // Get the Live Song object
  const song = new LiveAPI("live_set");

  if (!song.id) {
    post("Error: Could not connect to Live Set\n");
    return;
  }

  // Get song properties - LiveAPI.get() returns arrays!
  const tempo = getLiveValue(song, "tempo");
  const loopStart = getLiveValue(song, "loop_start"); // in beats
  const loopLength = getLiveValue(song, "loop_length"); // in beats
  const loopEnd = loopStart + loopLength;

  post("=== CutMarker Processing ===\n");
  post("Video: " + data.video.filename + "\n");
  post("Frame Rate: " + data.video.frameRate + " fps\n");
  post("Tempo: " + tempo + " BPM\n");
  post("Loop Region: " + loopStart.toFixed(2) + " - " + loopEnd.toFixed(2) + " beats\n");
  post("  (Loop start = bar " + Math.floor(loopStart / 4 + 1) + ")\n");
  post("Total markers in JSON: " + data.markers.length + "\n");

  // Check existing cue points and get their times
  existingCueTimes = getAllCuePointTimes(song);
  post("Existing cue points: " + existingCueTimes.length + "\n");

  // Determine starting number for markers
  if (markerPrefix) {
    // With a prefix, always start from 1
    markerNumberStart = 1;
    post("Using prefix: \"" + markerPrefix + "\" (starting from 1)\n");
  } else {
    // Without a prefix, continue from existing marker numbers
    const highestNum = getHighestMarkerNumber(song);
    markerNumberStart = highestNum + 1;
    post("No prefix set - continuing numbering from: " + markerNumberStart + "\n");
  }

  // Reset state
  pendingMarkers = [];
  currentMarkerIndex = 0;
  markerSong = song;
  createStats = { created: 0, skipped: 0, existing: 0 };

  // Build list of markers to create
  for (const marker of data.markers) {
    // Convert marker milliseconds to beats (relative to video start = 0)
    const markerBeatsFromStart = msToBeats(marker.milliseconds, tempo);

    // The marker's absolute position is relative to loop start
    // (frame 0 in video = loop start in Ableton)
    const absolutePosition = loopStart + markerBeatsFromStart;

    // Check if marker falls within the loop region
    if (absolutePosition < loopStart || absolutePosition > loopEnd) {
      post("Skipped marker #" + marker.index + " at " + marker.timecode +
        " (outside loop region: " + absolutePosition.toFixed(2) + " beats)\n");
      createStats.skipped++;
      continue;
    }

    pendingMarkers.push({
      position: absolutePosition,
      index: marker.index,
      timecode: marker.timecode
    });
  }

  post("Markers to create: " + pendingMarkers.length + "\n");
  post("Creating markers with delays to ensure proper creation...\n");

  // Start processing with task scheduling
  if (pendingMarkers.length > 0) {
    const startTask = new Task(processNextMarker);
    startTask.schedule(100);
  } else {
    post("No markers to create within loop region.\n");
  }
}

// Expose functions to Max
(globalThis as any).anything = anything;
(globalThis as any).text = text;
(globalThis as any).read = read;
(globalThis as any).testfile = testfile;
(globalThis as any).importjson = importjson;
(globalThis as any).processMarkers = processMarkers;
(globalThis as any).processMarkersFromData = processMarkersFromData;

/**
 * Process markers from a named Dict that was loaded externally
 * Usage: 
 *   1. Load JSON into a [dict] object in Max: [dict cutmarkers @import_json filepath]
 *   2. Send "fromdict cutmarkers" to this js object
 * @param dictName - name of the Dict containing the marker data
 */
function fromdict(dictName: string): void {
  post("Reading from Dict: " + dictName + "\n");

  try {
    const dict = new Dict(dictName);

    // Check if dict has content
    const keys = dict.getkeys();
    if (!keys || keys.length === 0) {
      post("Error: Dict '" + dictName + "' is empty or doesn't exist\n");
      post("Make sure you loaded the JSON first with:\n");
      post("  [dict " + dictName + " @import_json <filepath>]\n");
      return;
    }

    post("Found keys: " + keys.join(", ") + "\n");

    // Access nested Dict values using :: notation
    const filename = dict.get("video::filename");
    const frameRate = dict.get("video::frameRate");
    const durationMs = dict.get("video::duration::milliseconds");
    const durationFrames = dict.get("video::duration::frames");
    const durationTimecode = dict.get("video::duration::timecode");

    // Get markers array - Dict returns it as an array of sub-dicts
    const markersRaw = dict.get("markers");

    post("Video filename: " + filename + "\n");
    post("Frame rate: " + frameRate + "\n");
    post("Markers raw type: " + typeof markersRaw + "\n");

    // Build the data structure
    const data: CutMarkerData = {
      video: {
        filename: String(filename || "unknown"),
        frameRate: Number(frameRate) || 30,
        duration: {
          milliseconds: Number(durationMs) || 0,
          frames: Number(durationFrames) || 0,
          timecode: String(durationTimecode) || "00:00:00:00"
        }
      },
      markers: []
    };

    // Parse markers - they come as array indices in Dict
    // Try to get marker count by checking indices
    let markerIndex = 0;
    while (true) {
      const markerKey = "markers[" + markerIndex + "]";
      const index = dict.get(markerKey + "::index");

      if (index === undefined || index === null) {
        break; // No more markers
      }

      data.markers.push({
        index: Number(index),
        frame: Number(dict.get(markerKey + "::frame")) || 0,
        milliseconds: Number(dict.get(markerKey + "::milliseconds")) || 0,
        timecode: String(dict.get(markerKey + "::timecode")) || "00:00:00:00"
      });

      markerIndex++;
    }

    post("Parsed " + data.markers.length + " markers from Dict\n");

    if (data.markers.length === 0) {
      post("Error: No markers found in Dict\n");
      return;
    }

    processMarkersFromData(data);
  } catch (e: any) {
    post("Error reading Dict: " + (e.message || e) + "\n");
  }
}

// Expose functions to Max
(globalThis as any).anything = anything;
(globalThis as any).text = text;
(globalThis as any).read = read;
(globalThis as any).testfile = testfile;
(globalThis as any).importjson = importjson;
(globalThis as any).fromdict = fromdict;
(globalThis as any).processMarkers = processMarkers;
(globalThis as any).processMarkersFromData = processMarkersFromData;

/**
 * Show current loop region info (for debugging)
 */
function showloopinfo(): void {
  const song = new LiveAPI("live_set");

  if (!song.id) {
    post("Error: Could not connect to Live Set\n");
    return;
  }

  const tempo = getLiveValue(song, "tempo");
  const loopStart = getLiveValue(song, "loop_start");
  const loopLength = getLiveValue(song, "loop_length");
  const loopEnd = loopStart + loopLength;
  const loopEnabled = song.get("loop");

  post("=== Current Loop Region ===\n");
  post("Loop enabled: " + loopEnabled + "\n");
  post("Tempo: " + tempo + " BPM\n");
  post("Loop Start: " + loopStart.toFixed(2) + " beats (bar " + Math.floor(loopStart / 4 + 1) + ")\n");
  post("Loop Length: " + loopLength.toFixed(2) + " beats\n");
  post("Loop End: " + loopEnd.toFixed(2) + " beats (bar " + Math.floor(loopEnd / 4 + 1) + ")\n");

  // Convert to time
  const startSeconds = loopStart / (tempo / 60);
  const endSeconds = loopEnd / (tempo / 60);
  post("Loop Start Time: " + formatTime(startSeconds) + "\n");
  post("Loop End Time: " + formatTime(endSeconds) + "\n");
  post("\nMake sure your loop brace in Ableton is set correctly!\n");
  post("The loop brace should start where your video starts.\n");
}

/**
 * Format seconds as MM:SS
 */
function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const secsStr = secs < 10 ? "0" + secs : "" + secs;
  return mins + ":" + secsStr;
}

// State for deferred deletion
let deletePendingTimes: number[] = [];
let deleteCurrentIndex = 0;
let deleteSong: LiveAPI | null = null;
let deleteTotal = 0;
let deleteLoopStart = 0;
let deleteLoopEnd = 0;
let deleteIsLoopRegion = false;
let deleteRetryCount = 0;
const DELETE_MAX_RETRIES = 3;

/**
 * Process the next cue point deletion (called via Task)
 */
function processNextDeletion(): void {
  if (!deleteSong || deleteCurrentIndex >= deletePendingTimes.length) {
    // Done with this pass
    post("Pass complete. Deleted " + deleteTotal + " cue points.\n");

    // If this was a loop region deletion, verify and retry if needed
    if (deleteIsLoopRegion && deleteSong) {
      const remainingCues = getAllCuePointTimes(deleteSong);
      const stillInLoop = remainingCues.filter(
        time => time >= deleteLoopStart && time <= deleteLoopEnd
      );

      if (stillInLoop.length > 0 && deleteRetryCount < DELETE_MAX_RETRIES) {
        deleteRetryCount++;
        post("Found " + stillInLoop.length + " markers still in loop region. Retrying (attempt " + deleteRetryCount + ")...\n");

        // Set up another pass
        deletePendingTimes = stillInLoop;
        deleteCurrentIndex = 0;
        deleteTotal = stillInLoop.length;

        // Start another deletion pass
        const retryTask = new Task(processNextDeletion);
        retryTask.schedule(100);
        return;
      } else if (stillInLoop.length > 0) {
        post("Warning: " + stillInLoop.length + " markers remain after " + DELETE_MAX_RETRIES + " attempts.\n");
      } else {
        post("Verified: All markers cleared from loop region.\n");
      }
    }

    // Clean up
    deletePendingTimes = [];
    deleteCurrentIndex = 0;
    deleteSong = null;
    deleteTotal = 0;
    deleteIsLoopRegion = false;
    deleteLoopStart = 0;
    deleteLoopEnd = 0;
    deleteRetryCount = 0;
    return;
  }

  const time = deletePendingTimes[deleteCurrentIndex];

  // Set the song time
  deleteSong.set("current_song_time", time);

  // Small delay to ensure time is set, then delete cue
  const deleteTask = new Task(function () {
    if (!deleteSong) return;

    // Toggle (delete) the cue point
    deleteSong.call("set_or_delete_cue");

    deleteCurrentIndex++;

    // Schedule next deletion with delay
    const nextTask = new Task(processNextDeletion);
    nextTask.schedule(50); // 50ms delay between deletions
  });
  deleteTask.schedule(30); // 30ms delay after setting time
}

/**
 * Delete all existing cue points (useful for cleanup)
 */
function clearmarkers(): void {
  const song = new LiveAPI("live_set");

  if (!song.id) {
    post("Error: Could not connect to Live Set\n");
    return;
  }

  // Get all cue point times
  const cueTimes = getAllCuePointTimes(song);

  if (cueTimes.length === 0) {
    post("No cue points to delete.\n");
    return;
  }

  post("Deleting " + cueTimes.length + " cue points...\n");

  // Set up deferred deletion
  deletePendingTimes = cueTimes;
  deleteCurrentIndex = 0;
  deleteSong = song;
  deleteTotal = cueTimes.length;

  // Start deletion process
  const startTask = new Task(processNextDeletion);
  startTask.schedule(50);
}

/**
 * Delete cue points within the current loop region only
 */
function clearloop(): void {
  const song = new LiveAPI("live_set");

  if (!song.id) {
    post("Error: Could not connect to Live Set\n");
    return;
  }

  const loopStart = getLiveValue(song, "loop_start");
  const loopLength = getLiveValue(song, "loop_length");
  const loopEnd = loopStart + loopLength;

  post("Clearing markers in loop region: " + loopStart.toFixed(2) + " - " + loopEnd.toFixed(2) + " beats\n");

  // Get all cue point times
  const cueTimes = getAllCuePointTimes(song);

  // Filter to only those in the loop region
  const cuesInLoop = cueTimes.filter(time => time >= loopStart && time <= loopEnd);

  if (cuesInLoop.length === 0) {
    post("No cue points in loop region.\n");
    return;
  }

  post("Deleting " + cuesInLoop.length + " cue points in loop region...\n");

  // Set up deferred deletion with loop region tracking
  deletePendingTimes = cuesInLoop;
  deleteCurrentIndex = 0;
  deleteSong = song;
  deleteTotal = cuesInLoop.length;
  deleteIsLoopRegion = true;
  deleteLoopStart = loopStart;
  deleteLoopEnd = loopEnd;
  deleteRetryCount = 0;

  // Start deletion process
  const startTask = new Task(processNextDeletion);
  startTask.schedule(50);
}

// Expose additional functions
(globalThis as any).showloopinfo = showloopinfo;
(globalThis as any).clearmarkers = clearmarkers;
(globalThis as any).clearloop = clearloop;
(globalThis as any).setprefix = setprefix;

// Startup message
post("CutMarker loaded.\n");
post("Usage:\n");
post("  - 'setprefix <name>' - set marker name prefix (e.g., 'setprefix Cut' -> 'Cut 1', 'Cut 2')\n");
post("  - 'fromdict <dictname>' - create markers from a named Dict\n");
post("  - 'clearloop' - delete cue points in loop region only\n");
post("  - 'clearmarkers' - delete ALL cue points\n");
post("  - 'showloopinfo' - show current loop region settings\n");

// .ts files with this at the end become a script usable in a [js] or [jsui] object
let module = {};
export = {};
