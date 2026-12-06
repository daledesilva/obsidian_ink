import InkPlugin from "src/main";
import { Editor } from "obsidian";
import { activateNextEmbed, recordRecentFileSelection } from "src/logic/utils/storage";
import { buildDrawingEmbed } from "src/components/formats/current/utils/build-embeds";
import { createNewDrawingFile } from "./create-new-drawing-file";
import { requireActiveVaultNote } from "./require-vault-note";

//////////
//////////

export const insertNewDrawingFile = async (plugin: InkPlugin, editor: Editor) => {
    const activeFile = requireActiveVaultNote(plugin);
    if (!activeFile) return;
    const fileRef = await createNewDrawingFile(plugin, activeFile);
    recordRecentFileSelection("inkDrawing", fileRef.path);
    const embedStr = buildDrawingEmbed(fileRef.path, { writingAlignedViewBox: true });

    activateNextEmbed();
    const positionForEmbed = editor.getCursor();
    editor.replaceRange(embedStr, positionForEmbed);

    const positionForCursor = { ...positionForEmbed };
    const embedLines = embedStr.split(/\r\n|\r|\n/);
    positionForCursor.line += embedLines.length;
    editor.setCursor(positionForCursor);
};



