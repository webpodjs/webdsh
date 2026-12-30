# @webdsh/dsh-transfer

Files between the user's machine and the page's pod: uploads into the workspace, downloads of folders (as ZIP files) and of large files, a workspace's import from a ZIP file or a folder, and its export as a ZIP file.

- **The files page** (the right sidebar's Files): its header's Upload puts files, or a folder with everything in it, into the folder the tree shows, and Download as ZIP downloads that folder. A folder row's menu (right-click, or its ⋯) has the same for that folder: Upload files here, Upload a folder here, Download as ZIP. An upload replaces nothing: a file or folder whose name is taken in the folder is written as `name-2`, `name-3`, and so on.
- **A large file**: the Client's own Download (a file row's menu) reads the file whole over the Remote, up to the workspace files service's complete-file cap (`maxFileBytes`, 32 MiB), and fails above it. A file row's menu for a larger file adds Download (large file), which streams the file from the pod.
- **Import a workspace** (the workspace list's header, after Add workspace): from a ZIP file or a folder. Its files are written into a new folder of `/workspace`, named after the archive's or the folder's one top folder (an archive of one folder, as the Finder, Explorer or the Files app compress it, gives that folder's contents), else after the ZIP file, with `-2` and so on when the name is taken. The folder is then added as a workspace, with a new Session in it, as Add workspace adds a picked folder. The new Session's Add workspace lists the same imports, Import a ZIP file and Import a folder, after Clone from GitHub ([workspace sources](../workspace-sources/README.md)); there the folder imported becomes the new Session's workspace. A dialog shows the import's progress; Cancel there closes it while the file picker is open (a browser that reports no cancel of its picker leaves it open until then).
- **Export the workspace** (the Session header, before Open in WebCode): the Session's folder as `<folder>.zip`.

## Streams, not whole files

- **Upload, folder import**: each picked file is written into the pod as a stream (`pod.fs.writeFile` with the File's `stream()`), one file at a time.
- **ZIP import**: the ZIP file is read where it lies (a Blob: slices of it, not the whole): its central directory, then each entry's own slice, inflated by the browser's `DecompressionStream('deflate-raw')` and written as a stream; an entry whose data does not match its CRC or size fails the import. ZIP64 archives are read too. Stored and deflated entries are written; encrypted entries, other methods, symbolic links, unsafe paths (absolute, or with `..`) and macOS's `__MACOSX` resource forks are left out, and a notice counts what was left out.
- **ZIP download, export**: the archive is made as it is read. Each file comes from the pod as a stream (`pod.fs.createReadStream`), deflated by `CompressionStream('deflate-raw')`, with its sizes and CRC in a data descriptor after it; ZIP64 records where a file is 4 GiB or more, or the archive passes 4 GiB or 65535 entries. Symbolic links and special files are left out (a notice counts them); empty directories are kept.
- **Saving**: where the browser has the File System Access save dialog (`showSaveFilePicker`: Chromium on desktop), the dialog opens at the click, and the archive or file is written into the chosen file as it is made, whatever its size. Elsewhere (Firefox, Safari, mobile browsers) it is read into a Blob first, then downloaded with an `<a download>` of the Blob's URL. Browsers keep a large Blob on disk where they can; WebKit keeps it in memory, so a download there is bounded by the memory the tab may use.

## iOS and iPadOS

- WebKit drops a download that does not closely follow a tap. An archive or a file that takes more than 4 s to make waits once it is made: a notice says it is ready, and its Save downloads it. Safari then asks where to put the download (Files, or the Downloads folder).
- Folders cannot be picked there (nor on Android: `<input webkitdirectory>` picks files only on mobile), so Upload picks files, and Import a workspace takes a ZIP file. The Files app's Compress makes one of a folder.

## Limits

- A ZIP entry's name is read as UTF-8, whether or not the archive marks it so: names some old Windows tools wrote in a code page show garbled.
- Imported and uploaded files get the time they were written, not the archive's (`pod.fs.writeFile` takes none); an archive's times are the pod's, in the browser's time zone, to 2 s.
- A folder upload brings the folder's files and the folders on their way: a folder with no file in it is not in what the browser picks.
- The files page's tree shows new files as its directory watch reports them, else at its Reload.
- Only the pod's files: a folder of another execution host (a Session's remote host) has no transfer actions.

The plugin reaches the pod's files through the page's `globalThis.__WEBDSH__.pod` (`src/client/page-pod.ts`). Its Host half does nothing.

The package is a DSH bundle: its `cordis.patch.yml` inserts the row `webdsh-transfer` (`@webdsh/dsh-transfer`), which the webdsh bundle mounts ([bundle](../bundle/README.md)).

## Build and test

```sh
npm install
npm run build
npm test
npm run typecheck
```

The tests write archives and read them back, and, where `zip` and `unzip` are installed, check them against Info-ZIP's.
