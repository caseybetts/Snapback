import { installHost } from "./host.js";
import { KeyboardInput } from "./input.js";
import { loadLevelPack, type RoomAsset } from "./levels.js";
import { campaignRooms } from "./rooms.js";
import { createSession } from "./session.js";
import {
  addableCollections, copyDraftObject, copyRoomAsset, createClosingDoor, createDraftObject,
  createEmptyDraft, getDraftObject, listDraftObjects, parseDraftJson, pasteDraftObject, quickTools,
  removeDraftObject, serializeDraft, setDraftGeometry, updateDraftField, type DraftClipboard,
} from "./editor-data.js";
import { installEditorMap } from "./editor-map.js";
import { TILE } from "./room-authoring.js";
import type { Rect } from "./types.js";

function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing editor control: ${id}`);
  return node as T;
}

const editView = element("edit-view");
const playView = element("play-view");
const draftActions = element("draft-actions");
const backButton = element<HTMLButtonElement>("back-to-edit");
const playButton = element<HTMLButtonElement>("play-draft");
const fileStatus = element("file-status");
const playCanvas = element<HTMLCanvasElement>("room-canvas");
const floorArt = new Image();
floorArt.src = new URL("../assets/lab-floor.png", import.meta.url).href;
const clock = { nowUs: () => Math.round(performance.now() * 1000) };
let disposePlay: (() => void) | undefined;

function validate(room: RoomAsset) {
  return loadLevelPack({ order: [room.id], rooms: { [room.id]: room } });
}

function startPlay(room: RoomAsset): void {
  const pack = validate(room);
  if (!pack.ok) return;
  const session = createSession(pack.value);
  if (!session.ok) {
    fileStatus.textContent = session.error.message;
    return;
  }
  editView.hidden = draftActions.hidden = true;
  playView.hidden = backButton.hidden = false;
  playCanvas.focus();
  disposePlay = installHost(playCanvas, element("game-hud"), session.value, new KeyboardInput(), clock, floorArt);
}

backButton.addEventListener("click", () => {
  disposePlay?.();
  disposePlay = undefined;
  playView.hidden = backButton.hidden = true;
  editView.hidden = draftActions.hidden = false;
  playButton.focus();
});

const campaignSelect = element<HTMLSelectElement>("campaign-room");
campaignSelect.replaceChildren(...campaignRooms.map(room => new Option(room.title, room.id)));

const objectList = element("object-list");
const inspector = element("object-fields");
const diagnostics = element("draft-diagnostics");
const title = element("draft-title");
const selectionName = element("selection-name");
const remove = element<HTMLButtonElement>("remove-object");
const toolSelect = element<HTMLSelectElement>("map-tool");
const undoButton = element<HTMLButtonElement>("undo-draft");
const redoButton = element<HTMLButtonElement>("redo-draft");
const downloadButton = element<HTMLButtonElement>("download-draft");
const fileInput = element<HTMLInputElement>("draft-file");
const mapHelp = element("map-help");
const mapCanvas = element<HTMLCanvasElement>("editor-map");
let draft = createEmptyDraft();
let savedDraft = serializeDraft(draft);
let selectedKey: string | undefined = listDraftObjects(draft)[0]?.key;
let fileRequest = 0;
let gestureKey: string | undefined;
let pendingDoor: Rect | undefined;
let clipboard: DraftClipboard | undefined;
const unfinished = new Map<string, Map<string, string>>();
type DraftSelection = { room: RoomAsset; key: string | undefined };
type Edit = { before: DraftSelection; after: DraftSelection };
const undoHistory: Edit[] = [];
const redoHistory: Edit[] = [];
const historyLimit = 20;
let inspectorBefore: DraftSelection | undefined;
const draftSelection = (): DraftSelection => ({ room: draft, key: selectedKey });
const activeTool = () => addableCollections.find(tool => tool.collection === toolSelect.value);
toolSelect.append(...addableCollections.map(tool => new Option(`Add ${tool.label.toLowerCase()}`, tool.collection)));
const quickButtons = new Map<string, HTMLButtonElement>();
for (const id of quickTools) {
  const label = id ? addableCollections.find(tool => tool.collection === id)?.label : "Select and move";
  if (!label) continue;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", () => chooseTool(id));
  quickButtons.set(id, button);
}
element("quick-tools").append(...quickButtons.values());

function remember(before: DraftSelection, after: DraftSelection): void {
  if (before.room === after.room || serializeDraft(before.room) === serializeDraft(after.room)) return;
  undoHistory.push({ before, after });
  if (undoHistory.length > historyLimit) undoHistory.shift();
  redoHistory.length = 0;
}

function finishInspectorEdit(): void {
  if (inspectorBefore) remember(inspectorBefore, draftSelection());
  inspectorBefore = undefined;
}

function commitEdit(room: RoomAsset, key: string | undefined): void {
  finishInspectorEdit();
  const before = draftSelection();
  draft = room;
  selectedKey = key;
  remember(before, draftSelection());
}

function historyBlocked(): boolean {
  return unfinished.size > 0 || pendingDoor !== undefined || map.isGesturing();
}

function refreshHistoryControls(): void {
  const blocked = historyBlocked();
  const inspectorChanged = inspectorBefore !== undefined &&
    serializeDraft(inspectorBefore.room) !== serializeDraft(draft);
  undoButton.disabled = blocked || (!undoHistory.length && !inspectorChanged);
  redoButton.disabled = blocked || inspectorChanged || !redoHistory.length;
}

function restoreHistory(direction: "undo" | "redo"): boolean {
  if (historyBlocked()) return false;
  finishInspectorEdit();
  const source = direction === "undo" ? undoHistory : redoHistory;
  const destination = direction === "undo" ? redoHistory : undoHistory;
  const edit = source.pop();
  if (!edit) return false;
  const next = direction === "undo" ? edit.before : edit.after;
  destination.push(edit);
  draft = next.room;
  selectedKey = next.key;
  render();
  return true;
}

function chooseTool(id: string): void {
  finishInspectorEdit();
  pendingDoor = undefined;
  toolSelect.value = id;
  map.cancel();
  render();
}

const map = installEditorMap(mapCanvas, {
  onGestureChange() {
    renderValidation();
  },
  onSelect(key) {
    finishInspectorEdit();
    selectedKey = key;
    render();
  },
  onPreview(key, geometry) {
    if (!key) {
      renderValidation();
      return;
    }
    gestureKey = key;
    const candidate = setDraftGeometry(draft, key, geometry);
    drawMap(candidate);
    renderValidation(candidate);
    syncInspector(candidate);
  },
  onCommit(key, geometry) {
    if (key) commitEdit(setDraftGeometry(draft, key, geometry), key);
    gestureKey = undefined;
    render();
  },
  onCreate(geometry) {
    const tool = activeTool();
    if (!tool) return;
    if (tool.collection === "closingDoor") {
      if (geometry.kind !== "rect") return;
      if (!pendingDoor) {
        pendingDoor = geometry.value;
        render();
        return;
      }
      const created = createClosingDoor(draft, pendingDoor, geometry.value);
      pendingDoor = undefined;
      commitEdit(created.room, created.key);
    } else {
      const previousKeys = new Set(listDraftObjects(draft).map(object => object.key));
      const next = createDraftObject(draft, tool.collection, geometry);
      const key = listDraftObjects(next).find(object => !previousKeys.has(object.key))?.key;
      commitEdit(next, key ?? selectedKey);
    }
    toolSelect.value = "";
    render();
  },
  onCancel() {
    gestureKey = undefined;
    if (pendingDoor) {
      pendingDoor = undefined;
      toolSelect.value = "";
    }
    render();
  },
});

function drawMap(room = draft): void {
  map.draw({ room, selectedKey, tool: activeTool(), pendingDoor });
}

function renderValidation(room = draft): void {
  const loaded = validate(room);
  const problems: { text: string; key?: string }[] = [];
  if (!loaded.ok) {
    for (const diagnostic of loaded.error) {
      const [collection, index] = diagnostic.field?.split(".") ?? [];
      const visibleField = collection === "order" ? "id" : collection;
      const objects = listDraftObjects(room).filter(item => item.collection === visibleField || item.key === visibleField);
      const object = objects[index && /^\d+$/.test(index) ? Number(index) : 0];
      problems.push({
        text: [object?.id ?? diagnostic.field, diagnostic.message].filter(Boolean).join(" · "),
        key: object?.key,
      });
    }
  }
  for (const [key, fields] of unfinished) {
    const object = getDraftObject(draft, key);
    for (const field of fields.keys()) {
      const label = object?.fields.find(item => item.name === field)?.label ?? field;
      problems.push({ text: `${object?.label ?? key} · ${label} needs a complete value. Press Escape in the field to restore it.`, key });
    }
  }
  diagnostics.dataset.valid = String(problems.length === 0);
  diagnostics.replaceChildren(...(problems.length ? problems : [{ text: "Ready to playtest" }]).map(problem => {
    const row = document.createElement("li");
    if (problem.key) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "diagnostic-link";
      button.textContent = problem.text;
      button.addEventListener("click", () => {
        selectedKey = problem.key;
        render();
        const control = inspector.querySelector<Control>('[aria-invalid="true"]') ??
          inspector.querySelector<Control>("input, select, textarea");
        control?.focus();
      });
      row.append(button);
    } else {
      row.textContent = problem.text;
    }
    return row;
  }));
  const placing = pendingDoor !== undefined || map.isGesturing();
  playButton.disabled = problems.length > 0 || placing || gestureKey !== undefined;
  downloadButton.disabled = placing;
  refreshHistoryControls();
}

function renderObjectList(): void {
  objectList.replaceChildren(...listDraftObjects(draft).map(object => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = object.id && object.id !== object.label ? `${object.label} · ${object.id}` : object.label;
    button.dataset.objectKey = object.key;
    button.setAttribute("aria-pressed", String(selectedKey === object.key));
    button.addEventListener("click", () => {
      selectedKey = object.key;
      render();
      Array.from(objectList.querySelectorAll("button")).find(item => item.dataset.objectKey === object.key)?.focus();
    });
    return button;
  }));
}

type Field = NonNullable<ReturnType<typeof getDraftObject>>["fields"][number];
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function setControlValue(control: Control, field: Field, pending?: string): void {
  if (control instanceof HTMLInputElement && control.type === "checkbox") {
    control.checked = Boolean(field.value);
    return;
  }
  const value = field.unit === "tile" && typeof field.value === "number" ? field.value / TILE : field.value;
  control.value = pending ?? String(value ?? "");
  control.setAttribute("aria-invalid", String(pending !== undefined));
}

function readField(control: Control, field: Field): string | number | boolean | undefined {
  if (control instanceof HTMLInputElement && control.type === "checkbox") return control.checked;
  if (field.type !== "number") return control.value;
  const raw = control.value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) || raw.endsWith(".")) return undefined;
  const value = Number(raw) * (field.unit === "tile" ? TILE : 1);
  return Number.isFinite(value) && (field.unit === "seconds" || Number.isSafeInteger(value)) ? value : undefined;
}

function syncInspector(room = draft, except?: Control): void {
  if (!selectedKey) return;
  const object = getDraftObject(room, selectedKey);
  for (const control of inspector.querySelectorAll<Control>("[data-field]")) {
    const field = object?.fields.find(item => item.name === control.dataset.field);
    if (field && control !== except) setControlValue(control, field, unfinished.get(selectedKey)?.get(field.name));
  }
}

function renderInspector(): void {
  finishInspectorEdit();
  const key = selectedKey;
  const object = key && getDraftObject(draft, key);
  selectionName.textContent = object ? [...new Set([object.label, object.id])].filter(Boolean).join(" · ") : "Select an object to edit its properties.";
  remove.hidden = !object || !object.removable;
  inspector.replaceChildren();
  if (!key || !object) return;
  const pending = unfinished.get(key) ?? new Map<string, string>();
  for (const field of object.fields) {
    const label = document.createElement("label");
    label.className = "editor-field";
    label.textContent = field.unit ? `${field.label} (${field.unit === "tile" ? "tiles" : field.unit})` : field.label;
    let control: Control;
    if (field.type === "select") {
      control = document.createElement("select");
      for (const option of field.options ?? []) control.add(new Option(option.label, option.value));
      const current = String(field.value ?? "");
      if (!Array.from(control.options).some(option => option.value === current)) {
        control.add(new Option(current ? `${current} (missing)` : "None", current));
      }
    } else if (field.name === "hint") {
      control = document.createElement("textarea");
    } else {
      control = document.createElement("input");
      control.type = field.type === "boolean" ? "checkbox" : "text";
      if (field.type === "number") control.inputMode = "decimal";
    }
    control.dataset.field = field.name;
    setControlValue(control, field, pending.get(field.name));
    control.addEventListener("input", () => {
      const value = readField(control, field);
      if (value === undefined) {
        pending.set(field.name, control.value);
        unfinished.set(key, pending);
        control.setAttribute("aria-invalid", "true");
      } else {
        inspectorBefore ??= draftSelection();
        draft = updateDraftField(draft, key, field.name, value);
        pending.delete(field.name);
        if (!pending.size) unfinished.delete(key);
        control.setAttribute("aria-invalid", "false");
        title.textContent = draft.title || "Untitled room";
        drawMap();
        syncInspector(draft, control);
      }
      renderValidation();
    });
    control.addEventListener("keydown", event => {
      if ((event as KeyboardEvent).key !== "Escape" || !pending.has(field.name)) return;
      pending.delete(field.name);
      if (!pending.size) unfinished.delete(key);
      syncInspector();
      renderValidation();
    });
    control.addEventListener("blur", () => {
      finishInspectorEdit();
      refreshHistoryControls();
      if (pending.has(field.name)) return;
      const updated = getDraftObject(draft, key)?.fields.find(item => item.name === field.name);
      if (updated) setControlValue(control, updated);
    });
    label.append(control);
    inspector.append(label);
  }
}

function render(): void {
  title.textContent = draft.title || "Untitled room";
  for (const option of Array.from(toolSelect.options)) {
    option.disabled = (option.value === "entryDoor" && !!draft.entryDoor) ||
      (option.value === "exitDoor" && !!draft.exitDoor);
  }
  for (const [id, button] of quickButtons) button.setAttribute("aria-pressed", String(id === toolSelect.value));
  const tool = activeTool();
  mapCanvas.dataset.placing = String(Boolean(tool));
  mapHelp.textContent = pendingDoor ? "Draw the trigger on the far side of the door. Press Escape to cancel."
    : tool?.collection === "closingDoor" ? "Drag on the map to draw the doorway."
    : tool
    ? tool.geometry === "point" ? "Click the map to place the object." : "Drag on the map to draw the object."
    : "Drag objects to move them. Drag a corner handle to resize.";
  renderObjectList();
  renderInspector();
  drawMap();
  renderValidation();
}

function dirty(): boolean {
  return unfinished.size > 0 || serializeDraft(draft) !== savedDraft;
}

function replaceDraft(next: RoomAsset, message: string): void {
  if (dirty() && !window.confirm("Replace this draft and discard unexported edits?")) return;
  map.cancel();
  fileRequest++;
  draft = next;
  savedDraft = serializeDraft(draft);
  unfinished.clear();
  inspectorBefore = undefined;
  undoHistory.length = redoHistory.length = 0;
  clipboard = undefined;
  pendingDoor = undefined;
  selectedKey = listDraftObjects(draft)[0]?.key;
  toolSelect.value = "";
  fileStatus.textContent = message;
  render();
}

toolSelect.addEventListener("change", () => chooseTool(toolSelect.value));
undoButton.addEventListener("click", () => restoreHistory("undo"));
redoButton.addEventListener("click", () => restoreHistory("redo"));
remove.addEventListener("click", () => {
  if (!selectedKey || pendingDoor || map.isGesturing()) return;
  const next = removeDraftObject(draft, selectedKey);
  unfinished.delete(selectedKey);
  commitEdit(next, undefined);
  render();
});
element("new-draft").addEventListener("click", () => replaceDraft(createEmptyDraft(), "New room ready."));
element("copy-room").addEventListener("click", () => {
  const room = campaignRooms.find(item => item.id === campaignSelect.value);
  if (room) replaceDraft(copyRoomAsset(room), `Opened a draft of ${room.title}.`);
});
element("open-draft").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (!file) return;
  const request = ++fileRequest;
  try {
    const parsed = parseDraftJson(await file.text());
    if (request !== fileRequest) return;
    if (parsed.ok) replaceDraft(parsed.value, `Opened ${file.name}.`);
    else fileStatus.textContent = [parsed.error.field, parsed.error.message].filter(Boolean).join(" · ");
  } catch {
    if (request === fileRequest) fileStatus.textContent = "The file could not be read.";
  }
});

downloadButton.addEventListener("click", () => {
  if (pendingDoor || map.isGesturing()) return;
  if (unfinished.size && !window.confirm("Discard unfinished fields and download the current draft?")) return;
  finishInspectorEdit();
  unfinished.clear();
  const json = serializeDraft(draft);
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${draft.id.replace(/[^a-z0-9_-]+/gi, "-") || "snapback-room"}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  savedDraft = json;
  fileStatus.textContent = `Downloaded ${link.download}.`;
  render();
});
playButton.addEventListener("click", () => {
  if (unfinished.size || pendingDoor || map.isGesturing() || disposePlay) return;
  finishInspectorEdit();
  startPlay(draft);
});
document.addEventListener("keydown", event => {
  if (editView.hidden || event.defaultPrevented || event.isComposing) return;
  if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]")) return;
  if (event.key === "Escape" && pendingDoor) {
    chooseTool("");
    event.preventDefault();
    return;
  }
  if (!event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
  const key = event.key.toLowerCase();
  if (key === "z" || (key === "y" && !event.shiftKey)) {
    if (restoreHistory(key === "y" || event.shiftKey ? "redo" : "undo")) event.preventDefault();
    return;
  }
  if (event.shiftKey || map.isGesturing() || pendingDoor) return;
  if (key === "c" && selectedKey && !window.getSelection()?.toString()) {
    const copied = copyDraftObject(draft, selectedKey);
    if (!copied) return;
    clipboard = copied;
    fileStatus.textContent = "Object copied.";
    event.preventDefault();
  } else if (key === "v" && clipboard && unfinished.size === 0) {
    const pasted = pasteDraftObject(draft, clipboard);
    if (pasted) {
      commitEdit(pasted.room, pasted.key);
      fileStatus.textContent = "Object pasted.";
      render();
    } else {
      fileStatus.textContent = "There is no room for the copy at the available offsets.";
    }
    event.preventDefault();
  }
});
window.addEventListener("beforeunload", event => {
  if (dirty()) { event.preventDefault(); event.returnValue = ""; }
});
render();
