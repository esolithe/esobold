let updateMetadata = async () => {
    let remoteEndpoint = await getRemoteDataEndpoint();
    await fetch(`${remoteEndpoint}/api/data/metadata`, {
        method: "POST",
        body: "{}",
        headers: getAuthHeaders()
    })
        .catch(e => {
            handleError(e)
        })

}

let normalizeLibraryStorageName = (name, fallback = "Untitled") => {
    let normalized = `${name || ""}`.replaceAll(/[^\w()_\-'",!\[\].]/g, " ").replaceAll(/\s+/g, " ").trim()
    if (!normalized) {
        normalized = fallback
    }
    return normalized
}

let getLibraryMetaForName = (name) => {
    let normalizedName = normalizeLibraryStorageName(name)
    return (allCharacterNames || []).find(meta => normalizeLibraryStorageName(meta?.name) === normalizedName)
}

let getCharacterStorageKeyForName = (name) => {
    let meta = getLibraryMetaForName(name)
    let keyId = `${meta?.id || ""}`.trim() || normalizeLibraryStorageName(name)
    return `character_${keyId}`
}

let getRemoteManagerFilenameForName = (name) => {
    if (`${name || ""}`.trim() === "allCharacterMetadata") {
        return "allCharacterMetadata"
    }
    let meta = getLibraryMetaForName(name)
    if (meta?.id === undefined) {
        let resolvedId = normalizeLibraryStorageName(`${meta?.name}`.trim());
        return getNextAutoincrementName(resolvedId)
    }
    else {
        return meta?.id
    }
}

let removeLibraryMetaByName = (name) => {
    let normalizedName = normalizeLibraryStorageName(name)
    let targetMeta = getLibraryMetaForName(name)
    if (!!targetMeta?.id) {
        allCharacterNames = (allCharacterNames || []).filter(meta => `${meta?.id || ""}` !== `${targetMeta.id}`)
        return
    }
    allCharacterNames = (allCharacterNames || []).filter(meta => normalizeLibraryStorageName(meta?.name) !== normalizedName)
}

let getCharacterStorageKeyForMeta = (metaLike, fallbackName = "Untitled") => {
    let metaId = `${metaLike?.id || ""}`.trim()
    if (metaId !== "") {
        return `character_${metaId}`
    }
    return getCharacterStorageKeyForName(`${metaLike?.name || fallbackName}`)
}

let getRemoteManagerFilenameForMeta = (metaLike, fallbackName = "") => {
    let metaId = `${metaLike?.id || ""}`.trim()
    if (metaId !== "") {
        return metaId
    }
    return getRemoteManagerFilenameForName(`${metaLike?.name || fallbackName}`)
}

let getAutosavesForName = async (charName, shouldAlsoSave = false) => {
    let remoteDataSettings = JSON.parse(await indexeddb_load("remoteDataSettings"))
    if (!!remoteDataSettings) {
        let { autosaveMaxNumber, autosaveRemoteSync } = remoteDataSettings;
        let existingAutosaves = await getCharacterData(charName)
        if (!Array.isArray(existingAutosaves?.data)) {
            existingAutosaves = []
        }
        else {
            existingAutosaves = existingAutosaves.data
        }
        if (is_using_kcpp_with_server_saving() && autosaveRemoteSync) {
            await updateMetadata()
            try {
                await new Promise((resolve) => promptForAdminPassword(resolve));
                let autoSaves = await getServerSaves({ typeName: "Autosave" })
                let remoteAutosaveKey = getRemoteManagerFilenameForName(charName)
                if (autoSaves[remoteAutosaveKey] !== undefined) {
                    let remoteEndpoint = await getRemoteDataEndpoint();
                    let autosaveData = await fetch(`${remoteEndpoint}/api/data/get`, {
                        method: "POST",
                        headers: getAuthHeaders(),
                        body: JSON.stringify({ filename: remoteAutosaveKey })
                    })
                        .then(resp => resp.json())
                        .then(JSON.parse)

                    existingAutosaves.push(...autosaveData)
                }
            }
            catch (e) {
                console.error("Cannot retrieve autosaves from server", e)
            }
        }
        if (shouldAlsoSave) {
            let save = generate_savefile(true, true, true)
            existingAutosaves.push(save)
        }
        existingAutosaves = existingAutosaves.filter((v, i, a) => i === a.findIndex(c => c.saveCreationDate === v.saveCreationDate))
        // Sort from newest to oldest
        existingAutosaves = existingAutosaves.sort((a, b) => {
            try {
                return new Date(a?.saveCreationDate) > new Date(b?.saveCreationDate) ? -1 : 1
            }
            catch (e) {
                console.error("Cannot sort autosave dates", e)
                return 0;
            }
        })
        while (existingAutosaves.length > autosaveMaxNumber) {
            existingAutosaves.pop();
        }
        return existingAutosaves
    }
    return []
}

let saveAutosaveToServer = async (charName, existingAutosaves = undefined, explicitRemoteKey = undefined) => {
    let remoteDataSettings = JSON.parse(await indexeddb_load("remoteDataSettings"))
    if (!!remoteDataSettings) {
        let { remoteDataStorageUrl, autosaveMaxNumber, autosaveRemoteSync } = remoteDataSettings;
        if (is_using_kcpp_with_server_saving() && !!autosaveRemoteSync) {
            try {
                let remoteAutosaveKey = explicitRemoteKey || getRemoteManagerFilenameForName(charName)
                let remoteEndpoint = await getRemoteDataEndpoint();
                await fetch(`${remoteEndpoint}/api/data/delete`, {
                    method: "POST",
                    headers: getAuthHeaders(),
                    body: JSON.stringify({ filename: remoteAutosaveKey })
                })
                    .catch(e => {

                    })

                if (existingAutosaves !== undefined) {
                    let bodyData = {
                        filename: remoteAutosaveKey,
                        data: JSON.stringify(existingAutosaves),
                        type: "Autosave",
                        isEncrypted: "0",
                        thumbnail: null
                    };
                    let remoteEndpoint = await getRemoteDataEndpoint();
                    fetch(`${remoteEndpoint}/api/data/put`, {
                        method: "POST",
                        body: JSON.stringify(bodyData),
                        headers: getAuthHeaders()
                    })
                        .then(resp => resp.json())
                        .catch(e => {
                            handleError(e)
                        })
                }
            }
            catch (e) {
                console.error("Cannot sent autosaves to server", e)
            }
        }
    }
}

let syncAutosave = async (autosaveName, shouldAlsoSave = false) => {
    let charName = autosaveName.replaceAll(/[^\w()_\-'",!\[\].]/g, " ").replaceAll(/\s+/g, " ").trim().replace(" (Auto)", "") + " (Auto)"
    let existingAutosaves = await getAutosavesForName(charName, shouldAlsoSave)
    await saveKLiteAutosaveToIndexDB(charName, existingAutosaves)
    await saveAutosaveToServer(charName, existingAutosaves)
    return existingAutosaves
}

let removeAutosave = async (autosaveName) => {
    let charName = autosaveName.replaceAll(/[^\w()_\-'",!\[\].]/g, " ").replaceAll(/\s+/g, " ").trim().replace(" (Auto)", "") + " (Auto)"
    await indexeddb_save(getCharacterStorageKeyForName(charName))
    removeLibraryMetaByName(charName)
    updateCharacterListFromAll()
    await saveAutosaveToServer(charName, undefined, remoteAutosaveKey)
}

let removeFileFromServer = async (remoteEndpoint, fileName, isResolvedFilename = false) => {
    let targetFileName = isResolvedFilename ? `${fileName || ""}`.trim() : getRemoteManagerFilenameForName(fileName)
    if (targetFileName === "") {
        throw new Error("Missing remote filename for delete")
    }
    let message = await fetch(`${remoteEndpoint}/api/data/delete`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ filename: `${targetFileName}`.trim() })
    })
        .then(resp => resp.json())
    if (!!message?.success === false) {
        throw new Error(message?.error || `Could not delete ${targetFileName}`)
    }
    return message
}

let doesObjectHaveKeys = (data) => {
    return typeof data === "object" && Object.keys(data).length > 0
}

const LIBRARY_MANAGER_SCHEMA_VERSION = 2
const LIBRARY_THUMBNAIL_SCHEMA_VERSION = 1
const LIBRARY_THUMBNAIL_BLOCK_MAX_BYTES = 5 * 1024 * 1024
const LIBRARY_THUMBNAIL_MANIFEST_INDEXDB_KEY = "thumbnailStoreManifest"
const LIBRARY_THUMBNAIL_MANIFEST_REMOTE_FILENAME = "allThumbnailMetadata"
const LIBRARY_THUMBNAIL_BLOCK_INDEXDB_PREFIX = "thumbnailStoreBlock_"
const LIBRARY_THUMBNAIL_BLOCK_REMOTE_PREFIX = "thumbnailStoreBlock_"
const LIBRARY_THUMBNAIL_BLOCK_TYPE_NAME = "ThumbnailBlock"
const LIBRARY_REMOTE_SYNC_STATE_INDEXDB_KEY = "libraryRemoteSyncState"
const LIBRARY_PAGINATION_CHUNK_SIZE = 100
const LIBRARY_PAGINATION_SCROLL_THRESHOLD = 0.8
const LIBRARY_THUMBNAIL_CONCURRENCY_LIMIT = 3
const LIBRARY_SYNC_CONCURRENCY_LIMIT = 3
const LIBRARY_UPLOAD_CONCURRENCY_LIMIT = 3
const SYNC_MAX_UPLOAD_ATTEMPTS_PER_ITEM = 5
const SYNC_UPLOAD_ATTEMPT_DELAY = 3 * 1024 * 1024

let thumbnailStoreManifestCache = undefined
let pendingThumbnailStoreMigration = undefined
let thumbnailRemoteAccessContext = {
    endpoint: undefined,
    password: "",
    isEncrypted: false,
    remoteBlockSavesByFilename: undefined,
}
let pendingThumbnailBlockHydrationById = {}
let attemptedLocalThumbnailRegenerationHashes = new Set()

let parseJsonSafe = (rawData, fallbackData) => {
    if (rawData === undefined || rawData === null || rawData === "") {
        return fallbackData
    }
    if (typeof rawData === "object") {
        return rawData
    }
    try {
        return JSON.parse(rawData)
    }
    catch (_e) {
        return fallbackData
    }
}

let isEmptyDataApiPayload = (payload) => {
    if (payload === undefined || payload === null || payload === "" || payload === "{}") {
        return true
    }
    if (typeof payload === "object") {
        return Object.keys(payload).length === 0
    }
    return false
}

let getSerializedObjectSize = (obj) => {
    try {
        return new TextEncoder().encode(JSON.stringify(obj)).length
    }
    catch (_e) {
        return JSON.stringify(obj).length
    }
}

let getThumbnailBlockIndexDBKey = (blockId) => {
    return `${LIBRARY_THUMBNAIL_BLOCK_INDEXDB_PREFIX}${blockId}`
}

let getThumbnailBlockRemoteFilename = (blockId) => {
    return `${LIBRARY_THUMBNAIL_BLOCK_REMOTE_PREFIX}${blockId}`
}

let getThumbnailBlockIdFromPrefixedName = (nameLike, prefix) => {
    let value = `${nameLike || ""}`
    let resolvedPrefix = `${prefix || ""}`
    let prefixIndex = value.indexOf(resolvedPrefix)
    if (prefixIndex === -1) {
        return undefined
    }
    let blockId = value.substring(prefixIndex + resolvedPrefix.length).trim()
    return blockId === "" ? undefined : blockId
}

let normalizeThumbnailBlockPayload = (blockLike = undefined) => {
    let block = parseJsonSafe(blockLike, blockLike)
    if (!block || typeof block !== "object") {
        return undefined
    }
    if (typeof block.entries !== "object" || block.entries === null || Array.isArray(block.entries)) {
        return undefined
    }
    let normalizedEntries = {}
    Object.keys(block.entries).forEach(hash => {
        let normalizedHash = `${hash || ""}`.trim()
        let data = block.entries[hash]
        if (normalizedHash !== "" && typeof data === "string" && data.trim() !== "") {
            normalizedEntries[normalizedHash] = data
        }
    })
    return {
        schemaVersion: Number(block.schemaVersion) > 0 ? Number(block.schemaVersion) : LIBRARY_THUMBNAIL_SCHEMA_VERSION,
        entries: normalizedEntries
    }
}

let getLiveThumbnailHashSet = () => {
    let hashes = new Set()
    for (let i = 0; i < (allCharacterNames || []).length; i++) {
        let hash = `${allCharacterNames[i]?.thumbnailHash || ""}`.trim()
        if (hash !== "") {
            hashes.add(hash)
        }
    }
    return hashes
}

let createDefaultThumbnailManifest = () => {
    return {
        schemaVersion: LIBRARY_THUMBNAIL_SCHEMA_VERSION,
        maxBlockBytes: LIBRARY_THUMBNAIL_BLOCK_MAX_BYTES,
        blockOrder: [],
        hashToBlock: {},
        blockByteSize: {},
        pendingBlockIds: []
    }
}

let normalizeThumbnailManifest = (manifestLike = undefined) => {
    let normalized = Object.assign(createDefaultThumbnailManifest(), manifestLike || {})
    normalized.blockOrder = Array.isArray(normalized.blockOrder) ? normalized.blockOrder.map(x => `${x || ""}`.trim()).filter(x => x.length > 0) : []
    normalized.hashToBlock = (typeof normalized.hashToBlock === "object" && normalized.hashToBlock !== null) ? normalized.hashToBlock : {}
    normalized.blockByteSize = (typeof normalized.blockByteSize === "object" && normalized.blockByteSize !== null) ? normalized.blockByteSize : {}
    normalized.pendingBlockIds = Array.isArray(normalized.pendingBlockIds) ? normalized.pendingBlockIds.map(x => `${x || ""}`.trim()).filter(x => x.length > 0) : []
    normalized.maxBlockBytes = Number(normalized.maxBlockBytes) > 0 ? Number(normalized.maxBlockBytes) : LIBRARY_THUMBNAIL_BLOCK_MAX_BYTES
    return normalized
}

let getThumbnailManifestForTransport = (manifestLike = undefined) => {
    let manifest = normalizeThumbnailManifest(manifestLike)
    return {
        schemaVersion: manifest.schemaVersion,
        maxBlockBytes: manifest.maxBlockBytes,
        blockOrder: [...manifest.blockOrder],
        hashToBlock: Object.assign({}, manifest.hashToBlock),
        blockByteSize: Object.assign({}, manifest.blockByteSize)
    }
}

let loadThumbnailManifestFromIndexDB = async () => {
    if (thumbnailStoreManifestCache !== undefined) {
        return thumbnailStoreManifestCache
    }
    let manifestRaw = await indexeddb_load(LIBRARY_THUMBNAIL_MANIFEST_INDEXDB_KEY, "")
    thumbnailStoreManifestCache = normalizeThumbnailManifest(parseJsonSafe(manifestRaw, {}))
    return thumbnailStoreManifestCache
}

let saveThumbnailManifestToIndexDB = async (manifestLike) => {
    let normalized = normalizeThumbnailManifest(manifestLike)
    thumbnailStoreManifestCache = normalized
    await indexeddb_save(LIBRARY_THUMBNAIL_MANIFEST_INDEXDB_KEY, JSON.stringify(normalized))
    return normalized
}

let loadThumbnailBlockFromIndexDB = async (blockId) => {
    let blockRaw = await indexeddb_load(getThumbnailBlockIndexDBKey(blockId), "")
    let block = parseJsonSafe(blockRaw, {})
    if (!block || typeof block !== "object") {
        return { schemaVersion: LIBRARY_THUMBNAIL_SCHEMA_VERSION, entries: {} }
    }
    if (typeof block.entries !== "object" || block.entries === null) {
        block.entries = {}
    }
    return block
}

let saveThumbnailBlockToIndexDB = async (blockId, blockPayload) => {
    await indexeddb_save(getThumbnailBlockIndexDBKey(blockId), JSON.stringify(blockPayload))
}

let listLocalThumbnailBlockIds = async () => {
    let blockIds = new Set((await loadThumbnailManifestFromIndexDB()).blockOrder || [])

    try {
        for (let i = 0; i < localStorage.length; i++) {
            let keyName = localStorage.key(i)
            let blockId = getThumbnailBlockIdFromPrefixedName(keyName, LIBRARY_THUMBNAIL_BLOCK_INDEXDB_PREFIX)
            if (!!blockId) {
                blockIds.add(blockId)
            }
        }
    }
    catch (e) {
        console.error("Could not inspect localStorage for thumbnail blocks", e)
    }

    if (typeof open_browser_backup_db === "function") {
        try {
            let db = await open_browser_backup_db()
            let storeName = db?.objectStoreNames?.length > 0 ? db.objectStoreNames[0] : undefined
            if (!!storeName) {
                let indexedDbKeys = await new Promise(resolve => {
                    try {
                        let transaction = db.transaction(storeName, "readonly")
                        let request = transaction.objectStore(storeName).getAllKeys()
                        request.onsuccess = () => resolve(request.result || [])
                        request.onerror = () => resolve([])
                        transaction.onerror = () => resolve([])
                        transaction.onabort = () => resolve([])
                    }
                    catch (_e) {
                        resolve([])
                    }
                })
                for (let i = 0; i < indexedDbKeys.length; i++) {
                    let blockId = getThumbnailBlockIdFromPrefixedName(indexedDbKeys[i], LIBRARY_THUMBNAIL_BLOCK_INDEXDB_PREFIX)
                    if (!!blockId) {
                        blockIds.add(blockId)
                    }
                }
            }
            if (typeof db?.close === "function") {
                db.close()
            }
        }
        catch (e) {
            console.error("Could not inspect IndexedDB for thumbnail blocks", e)
        }
    }

    return [...blockIds].map(x => `${x || ""}`.trim()).filter(x => x.length > 0)
}

let getRemoteThumbnailBlockSavesByFilename = async () => {
    let savesByFilename = {}
    let mergeSaves = (saveMap) => {
        if (!saveMap || typeof saveMap !== "object") {
            return
        }
        Object.keys(saveMap).forEach(filename => {
            if (`${filename || ""}`.startsWith(LIBRARY_THUMBNAIL_BLOCK_REMOTE_PREFIX)) {
                savesByFilename[filename] = saveMap[filename]
            }
        })
    }
    mergeSaves(await getServerSaves({ typeName: LIBRARY_THUMBNAIL_BLOCK_TYPE_NAME }).catch((_e) => ({})))
    mergeSaves(await getServerSaves({ typeName: "Manager" }).catch((_e) => ({})))
    return savesByFilename
}

let setThumbnailRemoteAccessContext = ({ endpoint = undefined, password = "", isEncrypted = false } = {}) => {
    thumbnailRemoteAccessContext = {
        endpoint,
        password: `${password || ""}`,
        isEncrypted: !!isEncrypted,
        remoteBlockSavesByFilename: undefined,
    }
    pendingThumbnailBlockHydrationById = {}
}

let clearThumbnailRemoteAccessContext = () => {
    setThumbnailRemoteAccessContext({})
    attemptedLocalThumbnailRegenerationHashes.clear()
}

let tryRegenerateLocalThumbnailStoresForHash = async (hash) => {
    let normalizedHash = `${hash || ""}`.trim()
    if (normalizedHash === "" || attemptedLocalThumbnailRegenerationHashes.has(normalizedHash)) {
        return false
    }
    attemptedLocalThumbnailRegenerationHashes.add(normalizedHash)
    await ensureLibraryThumbnailStores().catch((_e) => undefined)
    let refreshedManifest = await loadThumbnailManifestFromIndexDB()
    return !!refreshedManifest?.hashToBlock?.[normalizedHash]
}

let getRemoteThumbnailBlockSavesForContext = async () => {
    if (thumbnailRemoteAccessContext.remoteBlockSavesByFilename === undefined) {
        thumbnailRemoteAccessContext.remoteBlockSavesByFilename = await getRemoteThumbnailBlockSavesByFilename().catch((_e) => ({}))
    }
    return thumbnailRemoteAccessContext.remoteBlockSavesByFilename
}

let fetchRemoteDataByFilename = async (remoteEndpoint, filename) => {
    return fetch(`${remoteEndpoint}/api/data/get`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ filename })
    }).then(resp => resp.json()).catch((_e) => {
        return undefined
    })
}

let parseRemoteThumbnailBlockPayload = async (payloadData, password, isPayloadEncrypted, decryptLabel = "Decrypting thumbnail block") => {
    if (isEmptyDataApiPayload(payloadData)) {
        return undefined
    }
    let decoded = payloadData
    if (isPayloadEncrypted) {
        decoded = await decrypt(password, payloadData, decryptLabel)
    }
    return normalizeThumbnailBlockPayload(parseJsonSafe(decoded, {}))
}

let hydrateThumbnailBlockFromServerOnDemand = async (blockId, hash = "") => {
    let normalizedBlockId = `${blockId || ""}`.trim()
    if (normalizedBlockId === "" || !is_using_kcpp_with_server_saving()) {
        return false
    }

    if (!!pendingThumbnailBlockHydrationById[normalizedBlockId]) {
        return pendingThumbnailBlockHydrationById[normalizedBlockId]
    }

    pendingThumbnailBlockHydrationById[normalizedBlockId] = (async () => {
        let endpoint = thumbnailRemoteAccessContext.endpoint
        if (!endpoint) {
            endpoint = await getRemoteDataEndpoint().catch((_e) => undefined)
            thumbnailRemoteAccessContext.endpoint = endpoint
        }
        if (!endpoint) {
            return false
        }

        let filename = getThumbnailBlockRemoteFilename(normalizedBlockId)
        let remoteBlockSavesByFilename = await getRemoteThumbnailBlockSavesForContext()
        let remoteBlockMeta = remoteBlockSavesByFilename?.[filename]
        let remotePayload = await fetchRemoteDataByFilename(endpoint, filename)
        if (isEmptyDataApiPayload(remotePayload)) {
            return false
        }

        let isPayloadEncrypted = isRemoteEncryptedFlag(remoteBlockMeta?.isEncrypted)
        if (!remoteBlockMeta) {
            isPayloadEncrypted = !!thumbnailRemoteAccessContext.isEncrypted
        }
        let password = `${thumbnailRemoteAccessContext.password || window?.lastUsedSavePassword || ""}`
        if (isPayloadEncrypted && password.trim() === "") {
            console.warn(`Cannot hydrate encrypted thumbnail block without a password: ${normalizedBlockId}`)
            return false
        }

        let blockPayload = undefined
        try {
            blockPayload = await parseRemoteThumbnailBlockPayload(
                remotePayload,
                password,
                isPayloadEncrypted,
                `Decrypting thumbnail block ${normalizedBlockId}${hash ? ` (${hash.slice(0, 12)})` : ""}`
            )
        }
        catch (e) {
            console.error(`Could not decode remote thumbnail block ${normalizedBlockId}`, e)
            return false
        }

        if (!blockPayload) {
            return false
        }

        await saveThumbnailBlockToIndexDB(normalizedBlockId, blockPayload)
        return true
    })().catch((e) => {
        console.error(`Could not hydrate thumbnail block ${normalizedBlockId}`, e)
        return false
    }).finally(() => {
        delete pendingThumbnailBlockHydrationById[normalizedBlockId]
    })

    return pendingThumbnailBlockHydrationById[normalizedBlockId]
}

let computeThumbnailHash = async (thumbnailDataUrl) => {
    let value = `${thumbnailDataUrl || ""}`
    if (value.trim() === "") {
        return undefined
    }
    try {
        if (!!window?.crypto?.subtle) {
            let bytes = new TextEncoder().encode(value)
            let digest = await window.crypto.subtle.digest("SHA-256", bytes)
            return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("")
        }
    }
    catch (_e) {
    }
    try {
        return `legacy_${btoa(value).replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_").substring(0, 80)}`
    }
    catch (_e) {
        return `legacy_${value.length}_${Date.now()}`
    }
}

let buildThumbnailBlockPayload = (entriesByHash) => {
    return {
        schemaVersion: LIBRARY_THUMBNAIL_SCHEMA_VERSION,
        entries: entriesByHash
    }
}

let appendThumbnailEntriesToManifest = async (manifestLike, thumbnailEntries = []) => {
    let manifest = normalizeThumbnailManifest(manifestLike)
    let entries = (thumbnailEntries || []).filter(entry => {
        let hash = `${entry?.hash || ""}`.trim()
        let data = `${entry?.data || ""}`
        return hash.length > 0 && data.length > 0 && manifest.hashToBlock[hash] === undefined
    })
    if (entries.length === 0) {
        return false
    }

    let createdBlockCount = 0
    let currentEntries = {}

    let flushCurrentEntries = async () => {
        if (Object.keys(currentEntries).length === 0) {
            return
        }
        let blockId = `${Date.now()}_${manifest.blockOrder.length}_${createdBlockCount++}`
        let payload = buildThumbnailBlockPayload(currentEntries)
        await saveThumbnailBlockToIndexDB(blockId, payload)
        manifest.blockOrder.push(blockId)
        if (!manifest.pendingBlockIds.includes(blockId)) {
            manifest.pendingBlockIds.push(blockId)
        }
        manifest.blockByteSize[blockId] = getSerializedObjectSize(payload)
        Object.keys(currentEntries).forEach(hash => {
            manifest.hashToBlock[hash] = blockId
        })
        currentEntries = {}
    }

    for (let i = 0; i < entries.length; i++) {
        let { hash, data } = entries[i]
        let tryEntries = Object.assign({}, currentEntries, { [hash]: data })
        let payloadSize = getSerializedObjectSize(buildThumbnailBlockPayload(tryEntries))
        if (Object.keys(currentEntries).length > 0 && payloadSize > manifest.maxBlockBytes) {
            await flushCurrentEntries()
            tryEntries = { [hash]: data }
        }
        currentEntries = tryEntries
    }

    await flushCurrentEntries()
    await saveThumbnailManifestToIndexDB(manifest)
    return true
}

let registerThumbnailDataUrl = async (thumbnailDataUrl) => {
    let normalizedValue = `${thumbnailDataUrl || ""}`.trim()
    if (normalizedValue === "") {
        return undefined
    }
    let manifest = await loadThumbnailManifestFromIndexDB()
    let hash = await computeThumbnailHash(normalizedValue)
    if (!hash) {
        return undefined
    }
    if (manifest.hashToBlock[hash] === undefined) {
        await appendThumbnailEntriesToManifest(manifest, [{ hash, data: normalizedValue }])
    }
    return hash
}

let ensureLibraryThumbnailStores = async () => {
    if (!!pendingThumbnailStoreMigration) {
        return pendingThumbnailStoreMigration
    }

    pendingThumbnailStoreMigration = (async () => {
        let manifest = await loadThumbnailManifestFromIndexDB()
        let metadataChanged = false
        let newEntries = []
        let newlySeenHashes = new Set()

        for (let i = 0; i < (allCharacterNames || []).length; i++) {
            let meta = allCharacterNames[i]
            if (!meta || typeof meta !== "object") {
                continue
            }
            let thumbnailData = typeof meta.thumbnail === "string" ? meta.thumbnail.trim() : ""
            if (thumbnailData !== "") {
                let hash = await computeThumbnailHash(thumbnailData)
                if (!!hash) {
                    if (`${meta?.thumbnailHash || ""}`.trim() !== hash) {
                        meta.thumbnailHash = hash
                        metadataChanged = true
                    }
                    if (manifest.hashToBlock[hash] === undefined && !newlySeenHashes.has(hash)) {
                        newEntries.push({ hash, data: thumbnailData })
                        newlySeenHashes.add(hash)
                    }
                }
                delete meta.thumbnail
                metadataChanged = true
            }
            else if (`${meta?.thumbnailHash || ""}`.trim() === "" && meta?.thumbnailHash !== undefined) {
                delete meta.thumbnailHash
                metadataChanged = true
            }
        }

        if (newEntries.length > 0) {
            await appendThumbnailEntriesToManifest(manifest, newEntries)
            manifest = await loadThumbnailManifestFromIndexDB()
        }

        if (metadataChanged) {
            await Promise.resolve(updateCharacterListFromAll())
        }
        return {
            metadataChanged,
            newThumbnailCount: newEntries.length,
            manifest
        }
    })().catch((e) => {
        console.error("Could not migrate thumbnail stores", e)
        return {
            metadataChanged: false,
            newThumbnailCount: 0,
            manifest: thumbnailStoreManifestCache || createDefaultThumbnailManifest()
        }
    }).finally(() => {
        pendingThumbnailStoreMigration = undefined
    })

    return pendingThumbnailStoreMigration
}

window.registerThumbnailDataUrl = registerThumbnailDataUrl
window.ensureLibraryThumbnailStores = ensureLibraryThumbnailStores

let getCachedThumbnailForMeta = (meta) => {
    if (typeof meta?.thumbnail === "string" && meta.thumbnail.trim() !== "") {
        return meta.thumbnail
    }
    return undefined
}

let loadThumbnailForMeta = async (meta) => {
    let attemptHardRefreshOfThumbnail = async () => {
        try {
            // Load full data and regenerate thumbnails if missing
            waitingToast.setText(`Thumbnail for ${meta.name} is not saved, regenerating...`)
            waitingToast.show()
            let data = await getCharacterData(meta.id)
            if (!!data?.image) {
                let dataUrl = !!data?.thumbnail ? data?.thumbnail : await generateThumbnail(data.image, [256, 256])
                let thumbnailHash = undefined
                if (typeof window?.registerThumbnailDataUrl === "function") {
                    thumbnailHash = await window.registerThumbnailDataUrl(dataUrl)
                }
                data.thumbnail = dataUrl;
                data.thumbnailHash = thumbnailHash;
                data.hasTriedFallbackThumbnailGen = true;
                await indexeddb_save(getCharacterStorageKey(data.id), JSON.stringify(data))
                if (!!thumbnailHash) {
                    upsertCharacterMetadata({ id: data.id, name: data.name, thumbnailHash: thumbnailHash, type: (meta?.type || "Character") })
                }
                else {
                    upsertCharacterMetadata({ id: data.id, name: data.name, thumbnail: dataUrl, type: (meta?.type || "Character") })
                }
                updateCharacterListFromAllDe();
                libraryChangesOccurred = true;
                waitingToast.hide();
                return dataUrl;
            }
        }
        catch (e) {
            console.error(`Failed to regenerate thumbnail: ${e}`, e)
        }
        finally {
            waitingToast.hide()
        }
        
        return undefined
    }
    
    let cached = getCachedThumbnailForMeta(meta)
    if (!!cached) {
        return cached
    }
    let hash = `${meta?.thumbnailHash || ""}`.trim()
    if (hash === "") {
        return await attemptHardRefreshOfThumbnail()
    }

    let manifest = await loadThumbnailManifestFromIndexDB()
    let blockId = manifest.hashToBlock[hash]
    if (!blockId) {
        let regenerated = await tryRegenerateLocalThumbnailStoresForHash(hash)
        if (regenerated) {
            manifest = await loadThumbnailManifestFromIndexDB()
            blockId = manifest.hashToBlock[hash]
        }
    }
    if (!blockId) {
        return await attemptHardRefreshOfThumbnail()
    }

    let block = await loadThumbnailBlockFromIndexDB(blockId)
    if (!!block?.entries && typeof block.entries[hash] === "string" && block.entries[hash].trim() !== "") {
        return block.entries[hash]
    }

    let didHydrateBlock = await hydrateThumbnailBlockFromServerOnDemand(blockId, hash)
    if (!didHydrateBlock) {
        let regenerated = await tryRegenerateLocalThumbnailStoresForHash(hash)
        if (!regenerated) {
            return undefined
        }
        manifest = await loadThumbnailManifestFromIndexDB()
        blockId = manifest.hashToBlock[hash]
        if (!blockId) {
            return undefined
        }
        block = await loadThumbnailBlockFromIndexDB(blockId)
        if (!!block?.entries && typeof block.entries[hash] === "string" && block.entries[hash].trim() !== "") {
            return block.entries[hash]
        }
        return await attemptHardRefreshOfThumbnail()
    }

    block = await loadThumbnailBlockFromIndexDB(blockId)
    if (!!block?.entries && typeof block.entries[hash] === "string" && block.entries[hash].trim() !== "") {
        return block.entries[hash]
    }

    return await attemptHardRefreshOfThumbnail()
}

window.getCachedThumbnailForMeta = getCachedThumbnailForMeta
window.loadThumbnailForMeta = loadThumbnailForMeta

let getMetaThumbnailUrl = (meta) => {
    let thumbnailData = getCachedThumbnailForMeta(meta)
    if (!!thumbnailData) {
        return `url(${thumbnailData})`
    }
    return undefined
}

let hydrateTileThumbnail = async (tileElem, meta) => {
    if (!tileElem || !meta) {
        return
    }
    let thumbnailData = await loadThumbnailForMeta(meta)
    if (!!thumbnailData && !!tileElem?.isConnected) {
        tileElem.style.backgroundImage = `url(${thumbnailData})`
    }
}

let buildCompactMetadataEntries = (entries) => {
    return (entries || []).map(meta => {
        let compact = Object.assign({}, meta)
        delete compact.thumbnail
        let hash = `${compact?.thumbnailHash || ""}`.trim()
        if (hash === "") {
            delete compact.thumbnailHash
        }
        return compact
    })
}

let buildManagerMetadataPayloadForEntries = async (entries = []) => {
    await ensureLibraryThumbnailStores()
    return {
        schemaVersion: LIBRARY_MANAGER_SCHEMA_VERSION,
        entries: buildCompactMetadataEntries(entries || []),
        thumbnailManifest: {
            filename: LIBRARY_THUMBNAIL_MANIFEST_REMOTE_FILENAME,
            blockPrefix: LIBRARY_THUMBNAIL_BLOCK_REMOTE_PREFIX,
            blockType: LIBRARY_THUMBNAIL_BLOCK_TYPE_NAME,
            schemaVersion: LIBRARY_THUMBNAIL_SCHEMA_VERSION
        }
    }
}

let buildManagerMetadataPayload = async () => {
    return buildManagerMetadataPayloadForEntries(allCharacterNames || [])
}

let normalizeRemoteSyncState = (stateLike = undefined) => {
    let normalized = Object.assign({
        version: 1,
        metadataHash: "",
        itemHashes: {}
    }, stateLike || {})
    if (typeof normalized.itemHashes !== "object" || normalized.itemHashes === null) {
        normalized.itemHashes = {}
    }
    normalized.metadataHash = `${normalized.metadataHash || ""}`
    return normalized
}

let loadRemoteSyncState = async () => {
    let raw = await indexeddb_load(LIBRARY_REMOTE_SYNC_STATE_INDEXDB_KEY, "")
    return normalizeRemoteSyncState(parseJsonSafe(raw, {}))
}

let saveRemoteSyncState = async (stateLike) => {
    let normalized = normalizeRemoteSyncState(stateLike)
    await indexeddb_save(LIBRARY_REMOTE_SYNC_STATE_INDEXDB_KEY, JSON.stringify(normalized))
    return normalized
}

let yieldToEventLoop = async () => {
    await new Promise(resolve => setTimeout(resolve, 0))
}

let runWithConcurrencyLimit = async (items, concurrencyLimit, itemHandler) => {
    let rows = Array.isArray(items) ? items : []
    let maxConcurrency = Math.max(1, Number(concurrencyLimit) || 1)
    if (rows.length === 0) {
        return
    }

    let nextIndex = 0
    let worker = async () => {
        while (nextIndex < rows.length) {
            let currentIndex = nextIndex
            nextIndex += 1
            await itemHandler(rows[currentIndex], currentIndex, rows.length)
            await yieldToEventLoop()
        }
    }

    let workerCount = Math.min(maxConcurrency, rows.length)
    let workers = []
    for (let i = 0; i < workerCount; i++) {
        workers.push(worker())
    }
    await Promise.all(workers)
}

let getReferencedThumbnailBlockIds = (manifestLike) => {
    let manifest = normalizeThumbnailManifest(manifestLike)
    let blockIds = new Set((manifest.blockOrder || []).map(x => `${x || ""}`.trim()).filter(x => x.length > 0))
    Object.keys(manifest.hashToBlock || {}).forEach(hash => {
        let blockId = `${manifest.hashToBlock[hash] || ""}`.trim()
        if (blockId !== "") {
            blockIds.add(blockId)
        }
    })
    return [...blockIds]
}

let buildRemoteThumbnailBlockIdSet = (remoteBlockSavesByFilename = {}) => {
    let remoteBlockIds = new Set()
    Object.keys(remoteBlockSavesByFilename || {}).forEach(filename => {
        let blockId = getThumbnailBlockIdFromPrefixedName(filename, LIBRARY_THUMBNAIL_BLOCK_REMOTE_PREFIX)
        if (!!blockId) {
            remoteBlockIds.add(blockId)
        }
    })
    return remoteBlockIds
}

let normalizeRemotePayloadString = (payloadData) => {
    if (typeof payloadData === "string") {
        return payloadData
    }
    return JSON.stringify(payloadData)
}

let isRemoteEncryptedFlag = (valueLike) => {
    let normalized = `${valueLike ?? ""}`.trim().toLowerCase()
    return valueLike === true || valueLike === 1 || normalized === "1" || normalized === "true"
}

let promptForOldLibrarySavePassword = async () => {
    let oldPassword = await new Promise(resolve => {
        inputBox("Current password", "Please input the previous save password to migrate server data:", "", "(Input Previous Save Password)", () => {
            let userinput = `${getInputBoxValue() || ""}`.trim()
            resolve(userinput)
        }, false, false, true)
        document.getElementById("inputboxcontainerinput")?.focus()
    })

    let normalizedPassword = `${oldPassword || ""}`.trim()
    if (normalizedPassword === "") {
        throw new Error("Previous save password is required to migrate encrypted server data")
    }

    return normalizedPassword
}

let promptForOptionalPreviousLibrarySavePassword = async () => {
    let oldPassword = await new Promise(resolve => {
        inputBox("Previous password (optional)", "If you changed the save password, input the previous password to migrate encrypted server data. Leave blank to skip.", "", "(Input Previous Save Password)", () => {
            let userinput = `${getInputBoxValue() || ""}`.trim()
            resolve(userinput)
        }, false, false, true)
        document.getElementById("inputboxcontainerinput")?.focus()
    })

    return `${oldPassword || ""}`.trim()
}

let mergeServerSavesByFilename = (targetSavesByFilename, savesByKey, fallbackTypeName) => {
    if (!savesByKey || typeof savesByKey !== "object") {
        return
    }
    Object.keys(savesByKey).forEach(saveKey => {
        let saveMeta = savesByKey[saveKey]
        let filename = `${saveMeta?.name || saveKey || ""}`.trim()
        if (filename === "") {
            return
        }
        targetSavesByFilename[filename] = Object.assign({}, saveMeta || {}, {
            filename,
            typeName: `${saveMeta?.typeName || fallbackTypeName || "Manager"}`
        })
    })
}

let listRemoteLibrarySavesForMigration = async () => {
    let savesByFilename = {}
    mergeServerSavesByFilename(savesByFilename, await getServerSaves({ typeName: "Manager" }).catch((_e) => ({})), "Manager")
    mergeServerSavesByFilename(savesByFilename, await getServerSaves({ typeName: LIBRARY_THUMBNAIL_BLOCK_TYPE_NAME }).catch((_e) => ({})), LIBRARY_THUMBNAIL_BLOCK_TYPE_NAME)
    return savesByFilename
}

let migrateRemoteLibraryEncryptionState = async ({ remoteEndpoint, nextPassword, nextIsEncrypted }) => {
    let remoteSavesByFilename = await listRemoteLibrarySavesForMigration()
    let saveDescriptors = Object.values(remoteSavesByFilename).filter(desc => `${desc?.filename || ""}`.trim() !== "")
    if (saveDescriptors.length === 0) {
        return {
            migrated: false,
            migratedFileCount: 0,
        }
    }

    let encryptedDescriptors = saveDescriptors.filter(desc => isRemoteEncryptedFlag(desc?.isEncrypted))
    let plainDescriptors = saveDescriptors.filter(desc => !isRemoteEncryptedFlag(desc?.isEncrypted))
    let hasEncryptedRemoteData = encryptedDescriptors.length > 0
    let hasPlainRemoteData = encryptedDescriptors.length < saveDescriptors.length

    let descriptorsToMigrate = []
    let oldPassword = `${nextPassword || ""}`

    if (hasEncryptedRemoteData && !nextIsEncrypted) {
        oldPassword = await promptForOldLibrarySavePassword()
        descriptorsToMigrate = encryptedDescriptors
    }

    if (!hasEncryptedRemoteData && nextIsEncrypted && hasPlainRemoteData) {
        descriptorsToMigrate = plainDescriptors
    }

    if (hasEncryptedRemoteData && nextIsEncrypted) {
        if (hasPlainRemoteData) {
            descriptorsToMigrate = plainDescriptors
        }

        let previousPassword = await promptForOptionalPreviousLibrarySavePassword()
        let shouldReencryptExistingEncrypted = previousPassword !== "" && previousPassword !== `${nextPassword || ""}`
        if (shouldReencryptExistingEncrypted) {
            oldPassword = previousPassword
            descriptorsToMigrate = saveDescriptors
        }
    }

    let shouldMigrate = descriptorsToMigrate.length > 0

    if (!shouldMigrate) {
        return {
            migrated: false,
            migratedFileCount: 0,
        }
    }

    let migratedFileCount = 0
    let failedFiles = []

    for (let i = 0; i < descriptorsToMigrate.length; i++) {
        let saveMeta = descriptorsToMigrate[i]
        let filename = `${saveMeta?.filename || ""}`.trim()
        if (filename === "") {
            continue
        }

        try {
            let remotePayload = await fetchRemoteDataByFilename(remoteEndpoint, filename)
            if (isEmptyDataApiPayload(remotePayload)) {
                continue
            }

            let payloadIsEncrypted = isRemoteEncryptedFlag(saveMeta?.isEncrypted)
            let plaintextPayload = payloadIsEncrypted
                ? await decrypt(oldPassword, remotePayload, `Decrypting migrated remote save: ${filename}`)
                : normalizeRemotePayloadString(remotePayload)

            let nextPayload = nextIsEncrypted
                ? await encrypt(nextPassword, plaintextPayload, `Encrypting migrated remote save: ${filename}`)
                : plaintextPayload

            await upsertRemoteManagerDataFile(remoteEndpoint, {
                filename,
                data: nextPayload,
                type: `${saveMeta?.typeName || "Manager"}`,
                isEncrypted: nextIsEncrypted ? "1" : "0",
                group: saveMeta?.group || null,
                thumbnail: saveMeta?.thumbnail || null
            })

            migratedFileCount += 1
        }
        catch (e) {
            console.error(`Could not migrate remote save ${filename}`, e)
            failedFiles.push(filename)
        }
    }

    if (failedFiles.length > 0) {
        throw new Error(`Could not migrate ${failedFiles.length} remote file(s): ${failedFiles.join(", ")}`)
    }

    return {
        migrated: true,
        migratedFileCount,
    }
}

let deleteRemoteFileByFilename = async (remoteEndpoint, filename) => {
    return fetch(`${remoteEndpoint}/api/data/delete`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ filename })
    }).then(resp => resp.json()).catch((_e) => {
        return undefined
    })
}

let removeRemoteFileIfPresent = async (remoteEndpoint, filename) => {
    let normalizedFilename = `${filename || ""}`.trim()
    if (normalizedFilename === "") {
        throw new Error("Missing remote filename")
    }

    try {
        await removeFileFromServer(remoteEndpoint, normalizedFilename, true)
    }
    catch (e) {
        let text = `${e || ""}`.toLowerCase()
        if (!(text.includes("does not exists") || text.includes("does not exist"))) {
            throw e
        }
    }
}

let putRemoteDataFile = async (remoteEndpoint, bodyData) => {
    let message = await fetch(`${remoteEndpoint}/api/data/put`, {
        method: "POST",
        body: JSON.stringify(bodyData),
        headers: getAuthHeaders()
    }).then(resp => resp.json())
    if (!!message?.success === false) {
        console.error(message)
        throw new Error(message?.error || "Cannot save remote data")
    }
    return message
}

let upsertRemoteManagerDataFile = async (remoteEndpoint, bodyData) => {
    let sleepAsync = async (time) => {
        return new Promise((resolve) => setTimeout(resolve, time))
    }

    let filename = `${bodyData?.filename || ""}`.trim()
    if (filename === "") {
        throw new Error("Missing remote filename")
    }

    for (let i = 0; i <= SYNC_MAX_UPLOAD_ATTEMPTS_PER_ITEM; i++) {
        try {
            await removeRemoteFileIfPresent(remoteEndpoint, filename)

            return putRemoteDataFile(remoteEndpoint, bodyData)
        }
        catch (e) {
            if (i === SYNC_MAX_UPLOAD_ATTEMPTS_PER_ITEM) {
                throw e;
            }
            console.error(`Upload to server for ${filename} failed due to ${e}`, e)
            await sleepAsync(SYNC_UPLOAD_ATTEMPT_DELAY)
        }
    }
    
}

let syncThumbnailStoresToServer = async (password, isEncrypted) => {
    if (!is_using_kcpp_with_server_saving()) {
        return
    }

    let manifest = await loadThumbnailManifestFromIndexDB()
    let referencedBlockIds = getReferencedThumbnailBlockIds(manifest)
    let remoteBlockSavesByFilename = await getRemoteThumbnailBlockSavesByFilename().catch((_e) => ({}))
    let remoteBlockIdSet = buildRemoteThumbnailBlockIdSet(remoteBlockSavesByFilename)

    let pendingBlockSet = new Set((manifest.pendingBlockIds || []).map(x => `${x || ""}`.trim()).filter(x => x.length > 0))
    let missingReferencedBlockIds = referencedBlockIds.filter(blockId => !remoteBlockIdSet.has(blockId))
    missingReferencedBlockIds.forEach(blockId => pendingBlockSet.add(blockId))

    let pendingBlockIds = [...pendingBlockSet]
    let remoteEndpoint = await getRemoteDataEndpoint()
    let uploadedBlockIds = []
    let failedBlockIds = []
    let missingLocalBlockIds = []
    let referencedBlockIdSet = new Set(referencedBlockIds)

    for (let i = 0; i < pendingBlockIds.length; i++) {
        waitingToast.setText(`Syncing thumbnail blocks (${i + 1}/${pendingBlockIds.length})`)
        waitingToast.show()
        let blockId = pendingBlockIds[i]
        let blockData = await indexeddb_load(getThumbnailBlockIndexDBKey(blockId), "")
        if (blockData === undefined || blockData === "" || blockData === "{}") {
            if (referencedBlockIdSet.has(blockId)) {
                missingLocalBlockIds.push(blockId)
            }
            continue
        }

        let encodedBlockData = blockData
        if (isEncrypted) {
            encodedBlockData = await encrypt(password, encodedBlockData, `Encrypting thumbnail block ${i + 1}/${pendingBlockIds.length}`)
        }

        let filename = getThumbnailBlockRemoteFilename(blockId)
        let bodyData = {
            filename,
            data: encodedBlockData,
            isEncrypted: isEncrypted ? "1" : "0",
            group: null,
            thumbnail: null
        }

        let didUploadBlock = false
        try {
            await removeRemoteFileIfPresent(remoteEndpoint, filename)
            await putRemoteDataFile(remoteEndpoint, Object.assign({}, bodyData, {
                type: LIBRARY_THUMBNAIL_BLOCK_TYPE_NAME,
            }))
            didUploadBlock = true
        }
        catch (thumbnailTypeError) {
            try {
                await removeRemoteFileIfPresent(remoteEndpoint, filename)
                await putRemoteDataFile(remoteEndpoint, Object.assign({}, bodyData, {
                    type: "Manager",
                }))
                didUploadBlock = true
            }
            catch (managerTypeError) {
                console.error(`Could not upload thumbnail block ${filename}`, thumbnailTypeError, managerTypeError)
                failedBlockIds.push(blockId)
            }
        }

        if (didUploadBlock) {
            uploadedBlockIds.push(blockId)
        }

        blockData = undefined
        encodedBlockData = undefined
    }

    let syncReport = {
        referencedBlockCount: referencedBlockIds.length,
        pendingBeforeSync: (manifest.pendingBlockIds || []).length,
        missingRemoteBeforeSync: missingReferencedBlockIds.length,
        uploadedBlockCount: uploadedBlockIds.length,
        failedBlockIds: [...failedBlockIds],
        missingLocalBlockIds: [...missingLocalBlockIds],
    }
    window.lastThumbnailSyncReport = syncReport

    if (failedBlockIds.length > 0 || missingLocalBlockIds.length > 0) {
        manifest.pendingBlockIds = [...new Set([...(manifest.pendingBlockIds || []), ...failedBlockIds, ...missingLocalBlockIds])]
        await saveThumbnailManifestToIndexDB(manifest)
        throw new Error(`Thumbnail sync incomplete. Failed blocks: ${failedBlockIds.length}, missing local blocks: ${missingLocalBlockIds.length}`)
    }

    let manifestPayload = JSON.stringify(getThumbnailManifestForTransport(manifest))
    if (isEncrypted) {
        manifestPayload = await encrypt(password, manifestPayload, "Encrypting thumbnail manifest")
    }

    await upsertRemoteManagerDataFile(remoteEndpoint, {
        filename: LIBRARY_THUMBNAIL_MANIFEST_REMOTE_FILENAME,
        data: manifestPayload,
        type: "Manager",
        isEncrypted: isEncrypted ? "1" : "0",
        group: null,
        thumbnail: null
    })

    if (uploadedBlockIds.length > 0) {
        manifest.pendingBlockIds = manifest.pendingBlockIds.filter(id => !uploadedBlockIds.includes(id))
        await saveThumbnailManifestToIndexDB(manifest)
    }

    return syncReport
}

let hydrateThumbnailManifestFromServer = async (password, isEncrypted, explicitRemoteEndpoint = undefined) => {
    if (!is_using_kcpp_with_server_saving()) {
        return undefined
    }

    let remoteEndpoint = explicitRemoteEndpoint || thumbnailRemoteAccessContext.endpoint || await getRemoteDataEndpoint().catch((_e) => undefined)
    if (!remoteEndpoint) {
        return undefined
    }

    let manifestData = await fetchRemoteDataByFilename(remoteEndpoint, LIBRARY_THUMBNAIL_MANIFEST_REMOTE_FILENAME)
    if (isEmptyDataApiPayload(manifestData)) {
        return undefined
    }

    let parsedManifestData = isEncrypted
        ? await decrypt(password, manifestData, "Decrypting thumbnail manifest")
        : normalizeRemotePayloadString(manifestData)
    let remoteManifest = normalizeThumbnailManifest(parseJsonSafe(parsedManifestData, {}))
    remoteManifest.pendingBlockIds = []
    await saveThumbnailManifestToIndexDB(remoteManifest)
    return remoteManifest
}

let hydrateThumbnailStoresFromServer = async (password, isEncrypted) => {
    if (!is_using_kcpp_with_server_saving()) {
        return
    }
    let remoteEndpoint = await getRemoteDataEndpoint()
    let remoteBlockSavesByFilename = await getRemoteThumbnailBlockSavesByFilename().catch((_e) => ({}))

    let hydrationReport = {
        downloadedBlockCount: 0,
        skippedLocalBlockCount: 0,
        missingRemoteBlockIds: [],
        failedBlockIds: [],
    }

    try {
        let remoteManifest = await hydrateThumbnailManifestFromServer(password, isEncrypted, remoteEndpoint)
        if (!remoteManifest) {
            return hydrationReport
        }

        for (let i = 0; i < remoteManifest.blockOrder.length; i++) {
            let blockId = remoteManifest.blockOrder[i]
            let localBlockData = await indexeddb_load(getThumbnailBlockIndexDBKey(blockId), "")
            if (localBlockData !== undefined && localBlockData !== "" && localBlockData !== "{}") {
                hydrationReport.skippedLocalBlockCount += 1
                continue
            }

            let remoteBlockData = await fetch(`${remoteEndpoint}/api/data/get`, {
                method: "POST",
                headers: getAuthHeaders(),
                body: JSON.stringify({ filename: getThumbnailBlockRemoteFilename(blockId) })
            }).then(resp => resp.json()).catch((_e) => {
                return undefined
            })

            if (isEmptyDataApiPayload(remoteBlockData)) {
                hydrationReport.missingRemoteBlockIds.push(blockId)
                continue
            }

            try {
                let filename = getThumbnailBlockRemoteFilename(blockId)
                let remoteBlockMeta = remoteBlockSavesByFilename[filename]
                let isBlockEncrypted = isRemoteEncryptedFlag(remoteBlockMeta?.isEncrypted)
                if (!remoteBlockMeta) {
                    isBlockEncrypted = !!isEncrypted
                }
                let decodedBlockData = isBlockEncrypted ? await decrypt(password, remoteBlockData, `Decrypting thumbnail block ${i + 1}/${remoteManifest.blockOrder.length}`) : normalizeRemotePayloadString(remoteBlockData)
                let parsedBlockData = parseJsonSafe(decodedBlockData, {})
                if (!!parsedBlockData?.entries && typeof parsedBlockData.entries === "object") {
                    await saveThumbnailBlockToIndexDB(blockId, parsedBlockData)
                    hydrationReport.downloadedBlockCount += 1
                }
                else {
                    hydrationReport.failedBlockIds.push(blockId)
                }
            }
            catch (e) {
                console.error(`Could not hydrate thumbnail block ${blockId}`, e)
                hydrationReport.failedBlockIds.push(blockId)
            }
        }
    }
    catch (e) {
        console.error("Could not hydrate thumbnail stores from server", e)
        hydrationReport.failedBlockIds.push("manifest")
    }

    window.lastThumbnailHydrationReport = hydrationReport
    if (hydrationReport.missingRemoteBlockIds.length > 0 || hydrationReport.failedBlockIds.length > 0) {
        console.warn("Thumbnail hydration incomplete", hydrationReport)
    }

    return hydrationReport
}

let rebuildThumbnailStoresFromEntries = async (entriesByHash, maxBlockBytes) => {
    let normalizedMaxBlockBytes = Number(maxBlockBytes) > 0 ? Number(maxBlockBytes) : LIBRARY_THUMBNAIL_BLOCK_MAX_BYTES
    attemptedLocalThumbnailRegenerationHashes.clear()
    let baseManifest = createDefaultThumbnailManifest()
    baseManifest.maxBlockBytes = normalizedMaxBlockBytes
    await saveThumbnailManifestToIndexDB(baseManifest)
    let entryList = Object.keys(entriesByHash || {}).sort().map(hash => ({ hash, data: entriesByHash[hash] }))
    if (entryList.length > 0) {
        await appendThumbnailEntriesToManifest(baseManifest, entryList)
    }
    return loadThumbnailManifestFromIndexDB()
}

let pruneThumbnailStoresDeep = async ({ password = "", isEncrypted = false, includeRemote = false } = {}) => {
    await ensureLibraryThumbnailStores()

    let currentManifest = await loadThumbnailManifestFromIndexDB()
    let maxBlockBytes = Number(currentManifest.maxBlockBytes) > 0 ? Number(currentManifest.maxBlockBytes) : LIBRARY_THUMBNAIL_BLOCK_MAX_BYTES
    let liveHashSet = getLiveThumbnailHashSet()
    let localBlockIds = await listLocalThumbnailBlockIds()
    let localBlockIdSet = new Set(localBlockIds)
    let remoteBlockSavesByFilename = {}
    let remoteEndpoint = undefined

    if (includeRemote) {
        remoteEndpoint = await getRemoteDataEndpoint()
        remoteBlockSavesByFilename = await getRemoteThumbnailBlockSavesByFilename()
    }

    let candidateBlockIds = new Set((currentManifest.blockOrder || []).map(x => `${x || ""}`.trim()).filter(x => x.length > 0))
    localBlockIds.forEach(blockId => candidateBlockIds.add(blockId))
    Object.keys(remoteBlockSavesByFilename).forEach(filename => {
        let blockId = getThumbnailBlockIdFromPrefixedName(filename, LIBRARY_THUMBNAIL_BLOCK_REMOTE_PREFIX)
        if (!!blockId) {
            candidateBlockIds.add(blockId)
        }
    })

    let keptEntriesByHash = {}
    let stats = {
        candidateBlocks: candidateBlockIds.size,
        validBlocks: 0,
        localBlocksScanned: 0,
        remoteBlocksScanned: 0,
        malformedBlocks: 0,
        prunedHashes: 0,
        keptHashes: 0,
        conflictingHashes: 0,
        localBlocksDeleted: 0,
        remoteBlocksDeleted: 0,
        liveHashes: liveHashSet.size
    }

    let sortedCandidateBlockIds = [...candidateBlockIds].sort()
    for (let i = 0; i < sortedCandidateBlockIds.length; i++) {
        let blockId = sortedCandidateBlockIds[i]
        let blockPayload = normalizeThumbnailBlockPayload(await indexeddb_load(getThumbnailBlockIndexDBKey(blockId), ""))
        if (!!blockPayload) {
            stats.localBlocksScanned += 1
        }

        if (!blockPayload && includeRemote) {
            let filename = getThumbnailBlockRemoteFilename(blockId)
            let remoteSave = remoteBlockSavesByFilename[filename]
            if (!!remoteSave) {
                let remotePayload = await fetchRemoteDataByFilename(remoteEndpoint, filename)
                if (!isEmptyDataApiPayload(remotePayload)) {
                    let isRemotePayloadEncrypted = isRemoteEncryptedFlag(remoteSave?.isEncrypted)
                    try {
                        blockPayload = await parseRemoteThumbnailBlockPayload(remotePayload, password, isRemotePayloadEncrypted, `Decrypting thumbnail block ${filename}`)
                    }
                    catch (e) {
                        throw new Error(`Could not decrypt thumbnail block ${filename}. Confirm the save password and retry. (${e})`)
                    }
                    if (!!blockPayload) {
                        stats.remoteBlocksScanned += 1
                    }
                }
            }
        }

        if (!blockPayload) {
            if ((includeRemote && !!remoteBlockSavesByFilename[getThumbnailBlockRemoteFilename(blockId)]) || localBlockIdSet.has(blockId)) {
                stats.malformedBlocks += 1
            }
            continue
        }

        stats.validBlocks += 1
        let entryHashes = Object.keys(blockPayload.entries || {})
        for (let j = 0; j < entryHashes.length; j++) {
            let hash = `${entryHashes[j] || ""}`.trim()
            let data = blockPayload.entries[hash]
            if (hash === "" || typeof data !== "string" || data.trim() === "") {
                stats.prunedHashes += 1
                continue
            }
            if (!liveHashSet.has(hash)) {
                stats.prunedHashes += 1
                continue
            }
            if (keptEntriesByHash[hash] === undefined) {
                keptEntriesByHash[hash] = data
                stats.keptHashes += 1
                continue
            }
            if (keptEntriesByHash[hash] !== data) {
                stats.conflictingHashes += 1
            }
        }
    }

    let localBlockIdsToEvaluate = new Set([...(currentManifest.blockOrder || []), ...localBlockIds])
    let remoteFilenamesToEvaluate = new Set(Object.keys(remoteBlockSavesByFilename))

    let rebuiltManifest = await rebuildThumbnailStoresFromEntries(keptEntriesByHash, maxBlockBytes)
    let rebuiltBlockIds = new Set((rebuiltManifest.blockOrder || []).map(x => `${x || ""}`.trim()).filter(x => x.length > 0))

    let localBlockIdsToCheck = [...localBlockIdsToEvaluate]
    for (let i = 0; i < localBlockIdsToCheck.length; i++) {
        let blockId = localBlockIdsToCheck[i]
        if (blockId !== "" && !rebuiltBlockIds.has(blockId)) {
            await indexeddb_save(getThumbnailBlockIndexDBKey(blockId))
            stats.localBlocksDeleted += 1
        }
    }

    if (includeRemote) {
        await syncThumbnailStoresToServer(password, isEncrypted)
        let rebuiltFilenames = new Set((rebuiltManifest.blockOrder || []).map(blockId => getThumbnailBlockRemoteFilename(blockId)))
        let remoteFilenamesToCheck = [...remoteFilenamesToEvaluate]
        for (let i = 0; i < remoteFilenamesToCheck.length; i++) {
            let filename = remoteFilenamesToCheck[i]
            if (!rebuiltFilenames.has(filename)) {
                await deleteRemoteFileByFilename(remoteEndpoint, filename)
                stats.remoteBlocksDeleted += 1
            }
        }
    }

    stats.rebuiltBlocks = (rebuiltManifest.blockOrder || []).length
    return stats
}

let pruneLibraryThumbnailStores = () => {
    popupUtils.reset()
    msgboxYesNo("Repairing thumbnails can be slow on large libraries. Continue?", "Repair thumbnails", async () => {
        waitingToast.setText("Repairing thumbnail stores")
        waitingToast.show()
        try {
            await ensureLibraryThumbnailStores()

            let includeRemote = is_using_kcpp_with_server_saving()
            let savePassword = ""
            let saveIsEncrypted = false

            if (includeRemote) {
                await new Promise(resolve => promptForAdminPassword(resolve))
                await updateMetadata()
                window.lastUsedSavePassword = undefined
                let savePasswordData = await new Promise(resolve => promptForSavePassword(resolve))
                savePassword = `${savePasswordData?.password || ""}`
                saveIsEncrypted = !!savePasswordData?.isEncrypted
            }

            let stats = await pruneThumbnailStoresDeep({
                password: savePassword,
                isEncrypted: saveIsEncrypted,
                includeRemote
            })
            waitingToast.hide()
            msgbox(`Prune complete.\n\nLive hashes: ${stats.liveHashes}\nCandidate blocks: ${stats.candidateBlocks}\nValid blocks scanned: ${stats.validBlocks}\nKept hashes: ${stats.keptHashes}\nPruned hashes: ${stats.prunedHashes}\nConflicting hashes: ${stats.conflictingHashes}\nLocal blocks deleted: ${stats.localBlocksDeleted}\nRemote blocks deleted: ${stats.remoteBlocksDeleted}\nMalformed blocks: ${stats.malformedBlocks}\nRebuilt blocks: ${stats.rebuiltBlocks}`, "Prune thumbnails")
        }
        catch (e) {
            waitingToast.hide()
            handleError(`Could not prune thumbnail stores: ${e}`)
        }
    })
}

window.pruneLibraryThumbnailStores = pruneLibraryThumbnailStores

let putAllCharacterManagerData = () => {
    popupUtils.reset()

    msgboxYesNo("Are you sure you wish to add / update server data?", "Character manager", () => {
        promptForAdminPassword(() => {
            // Force a prompt for a new password
            window.lastUsedSavePassword = undefined
            promptForSavePassword(async (passwordData) => {
                try {
                    let { password, isEncrypted } = passwordData
                    waitingToast.setText("Preparing metadata")
                    waitingToast.show()
                    await updateMetadata()
                    waitingToast.setText("Preparing thumbnails")
                    waitingToast.show()
                    await ensureLibraryThumbnailStores()

                    let managerMetadataPayload = await buildManagerMetadataPayload()
                    let compactMetadataById = new Map((managerMetadataPayload?.entries || []).map(meta => [`${meta?.id || meta?.name || ""}`, meta]))
                    let remoteEndpoint = await getRemoteDataEndpoint();
                    let remoteSyncState = await loadRemoteSyncState()

                    waitingToast.setText("Migrating save encryption mode")
                    waitingToast.show()
                    let migrationResult = await migrateRemoteLibraryEncryptionState({
                        remoteEndpoint,
                        nextPassword: password,
                        nextIsEncrypted: isEncrypted,
                    })
                    let shouldForceResync = !!migrationResult?.migrated

                    if (shouldForceResync) {
                        remoteSyncState.itemHashes = {}
                        remoteSyncState.metadataHash = ""
                    }

                    let activeIds = new Set((managerMetadataPayload?.entries || []).map(meta => `${meta?.id || meta?.name || ""}`))
                    Object.keys(remoteSyncState.itemHashes || {}).forEach(itemId => {
                        if (!activeIds.has(itemId)) {
                            delete remoteSyncState.itemHashes[itemId]
                        }
                    })

                    waitingToast.setText("Repairing + syncing thumbnail blocks (pre-stage before library items)")
                    waitingToast.show()
                    await pruneThumbnailStoresDeep({
                        password,
                        isEncrypted,
                        includeRemote: true,
                    })

                    let remoteManagerSaves = await getServerSaves({ typeName: "Manager" })
                    if (typeof remoteManagerSaves !== "object" || remoteManagerSaves === null) {
                        remoteManagerSaves = {}
                    }
                    let remoteManagerNames = new Set()
                    Object.keys(remoteManagerSaves || {}).forEach(saveKey => {
                        let filename = `${remoteManagerSaves[saveKey]?.name || saveKey || ""}`.trim()
                        if (filename !== "") {
                            remoteManagerNames.add(filename)
                        }
                    })

                    try {
                        await runWithConcurrencyLimit(allCharacterNames, LIBRARY_SYNC_CONCURRENCY_LIMIT, async (c, currentIndex, totalCount) => {
                            let { id, name, type } = c
                            let data = await getCharacterData(id || name, true)
                            if (!doesObjectHaveKeys(data)) {
                                return
                            }

                            waitingToast.setText(`Uploading library item ${name} (${currentIndex + 1}/${totalCount})`)
                            waitingToast.show()

                            let generatedId = id || data?.id || getRemoteManagerFilenameForName(name)
                            let compactMeta = compactMetadataById.get(`${generatedId || name || ""}`) || compactMetadataById.get(`${name || ""}`) || {}
                            data.id = generatedId
                            data.name = name
                            data.type = type
                            delete data.thumbnail
                            if (`${compactMeta?.thumbnailHash || ""}`.trim() !== "") {
                                data.thumbnailHash = compactMeta.thumbnailHash
                            }
                            else {
                                delete data.thumbnailHash
                            }
                            data.favorite = !!c?.favorite

                            let plainData = JSON.stringify(data)
                            let plainDataHash = await computeThumbnailHash(plainData)
                            let remoteFilename = `${generatedId}`
                            let remoteFileExists = remoteManagerNames.has(remoteFilename)
                            let shouldUploadData = shouldForceResync || remoteSyncState.itemHashes[remoteFilename] !== plainDataHash || !remoteFileExists
                            if (!shouldUploadData) {
                                data = undefined
                                plainData = undefined
                                return
                            }

                            let encodedData = plainData
                            if (isEncrypted) {
                                encodedData = await encrypt(password, plainData, `Encrypting library item ${name} (${currentIndex + 1}/${totalCount})`)
                            }

                            let bodyData = {
                                filename: generatedId,
                                data: encodedData,
                                isEncrypted: isEncrypted ? "1" : "0",
                                group: null,
                                type: "Manager",
                                thumbnail: null
                            }
                            await upsertRemoteManagerDataFile(remoteEndpoint, bodyData)
                            remoteSyncState.itemHashes[remoteFilename] = plainDataHash
                            remoteManagerNames.add(remoteFilename)
                            data = undefined
                            plainData = undefined
                            encodedData = undefined
                        })

                        // Push metadata after character sync so hashes and references are up to date.
                        let name = "allCharacterMetadata", data = managerMetadataPayload
                        waitingToast.setText(`Uploading library metadata`)
                        waitingToast.show()
                        data = JSON.stringify(data)
                        let metadataHash = await computeThumbnailHash(data)
                        let shouldUploadMetadata = shouldForceResync || remoteSyncState.metadataHash !== metadataHash || !remoteManagerNames.has(name)
                        if (shouldUploadMetadata) {
                            if (isEncrypted) {
                                data = await encrypt(password, data, "Encrypting library metadata")
                            }
                            let bodyData = {
                                filename: name,
                                data: data,
                                isEncrypted: isEncrypted ? "1" : "0",
                                group: null,
                                type: "Manager",
                                thumbnail: null
                            }
                            await upsertRemoteManagerDataFile(remoteEndpoint, bodyData)
                            remoteSyncState.metadataHash = metadataHash
                            remoteManagerNames.add(name)
                        }
                        data = undefined
                    }
                    catch (e) {
                        throw new Error(`Error sending manager data: ${e}`)
                    }
                    await saveRemoteSyncState(remoteSyncState)
                }
                catch (e) {
                    handleError(`Error syncing library manager data: ${e}`)
                }
                finally {
                    waitingToast.hide()
                }
            });
        })
    })
}

window.putAllCharacterManagerData = putAllCharacterManagerData

let promptForSavePassword = (callback) => {
    if (window?.lastUsedSavePassword === undefined)
    {
        inputBox("Save password", "Please input save password (or leave blank for no password):", (window.lastUsedSavePassword || ""), "(Input Save Password)", async () => {
            let userinput = getInputBoxValue(), password = "";
            userinput = userinput.trim();
            if (userinput != null && userinput != "") {
                password = userinput
            }

            let isEncrypted = false;
            if (password.trim() !== "") {
                password = password.trim()
                isEncrypted = true
            }
            window.lastUsedSavePassword = password
            callback({ password, isEncrypted })
        }, false, false, true);
        document.getElementById("inputboxcontainerinput").focus()
    }
    else
    {
        callback({ password: window.lastUsedSavePassword, isEncrypted: window.lastUsedSavePassword !== "" })
    }
}

window.promptForSavePassword = promptForSavePassword

let loadAllCharacterManagerData = () => {
    popupUtils.reset();
    clearThumbnailRemoteAccessContext()
    return new Promise(resolve => {
        validateRemoteDataEndpoint().then(async () => {
            if (is_using_kcpp_with_server_saving()) {
                promptForAdminPassword(() => {
                    promptForSavePassword(async (passwordData) => {
                        let { password, isEncrypted } = passwordData
                        await updateMetadata()
                        let name = "allCharacterMetadata"
                        waitingToast.setText(`Receiving data ${name}`)
                        waitingToast.show()
                        let remoteEndpoint = await getRemoteDataEndpoint();
                        setThumbnailRemoteAccessContext({ endpoint: remoteEndpoint, password, isEncrypted })
                        let saveData = await fetch(`${remoteEndpoint}/api/data/get`, {
                            method: "POST",
                            headers: getAuthHeaders(),
                            body: JSON.stringify({ filename: name })
                        })
                            .then(resp => resp.json())
                            .catch(e => {
                                console.error(e)
                            })

                        let managerStoredData = []
                        if (!!saveData && !isEmptyDataApiPayload(saveData)) {
                            try
                            {
                                let managerData = isEncrypted ? await decrypt(password, saveData, "Decrypting library metadata") : saveData;
                                managerData = JSON.parse(managerData)
                                if (Array.isArray(managerData)) {
                                    managerStoredData = managerData
                                }
                                else if (Array.isArray(managerData?.entries)) {
                                    managerStoredData = managerData.entries
                                }
                            }
                            catch (e) {
                                console.error(e)
                            }
                        }

                        await hydrateThumbnailManifestFromServer(password, isEncrypted, remoteEndpoint)

                        allCharacterNames.push(...managerStoredData)
                        allCharacterNames = allCharacterNames.map(meta => {
                            if (meta?.id === undefined) {
                                let resolvedId = normalizeLibraryStorageName(`${meta?.name}`.trim());
                                return Object.assign({ id: getNextAutoincrementName(resolvedId) }, meta);
                            }
                            else {
                                return meta
                            }
                        });
                        await ensureLibraryThumbnailStores()
                        updateCharacterListFromAll()
                        waitingToast.hide()
                        resolve()
                    })
                })
            }
            else {
                clearThumbnailRemoteAccessContext()
                await ensureLibraryThumbnailStores()
                updateCharacterListFromAll()
                waitingToast.hide()
                resolve()
            }
        }).catch(e => {
            console.error(e)
            clearThumbnailRemoteAccessContext()
            waitingToast.hide()
            resolve()
        })
    })
}

window.loadAllCharacterManagerData = loadAllCharacterManagerData

let migrateOldData = async () => {
    let saveKLiteSaveToIndexDBIfNew = (name, data) => {
        if (getLibraryMetaForName(name) === undefined) {
            return Promise.resolve(saveKLiteSaveToIndexDB(name, data))
        }
        return Promise.resolve(false)
    }
    let saveKLiteScenarioToIndexDBIfNew = (name, data) => {
        if (getLibraryMetaForName(name) === undefined) {
            return Promise.resolve(saveKLiteScenarioToIndexDB(name, data))
        }
        return Promise.resolve(false)
    }

    // Handle saves from IndexDB slots
    let slotpromises = [];
    for (let i = 0; i < SAVE_SLOTS; ++i) {
        slotpromises.push(Promise.all([indexeddb_load("slot_" + i + "_meta", ""), indexeddb_load("slot_" + i + "_data", "")]));
    }
    await Promise.all((await Promise.all(slotpromises)).map(res => {
        let [name, data] = res
        return {
            name,
            data: data
        }
    }).filter(res => !!res.name && !!res.data).map(res => saveKLiteSaveToIndexDBIfNew(res.name, JSON.parse(res.data))))

    // Handle scenario slots from IndexDB
    let scenariopromises = [];
    for (let i = 0; i < SCENARIO_SLOTS; ++i) {
        scenariopromises.push(Promise.all([indexeddb_load("scenario_" + i + "_meta", ""), indexeddb_load("scenario_" + i + "_data", "")]));
    }
    await Promise.all((await Promise.all(scenariopromises)).map(res => {
        let [sname, sdata] = res
        if (!sname || !sdata) return null
        let story = decompress_story(sdata)
        if (!story) return null
        return { name: sname, data: story }
    }).filter(res => !!res).map(res => saveKLiteScenarioToIndexDBIfNew(res.name, res.data)))

    // Handle saves from server slots
    let fetchDataForSlot = (slot) => {
        return fetch(apply_proxy_url(custom_kobold_endpoint + koboldcpp_savedata_load_endpoint), {
            method: 'POST', // or 'PUT'
            headers: get_kobold_header(),
            body: JSON.stringify({
                "slot": slot,
            }),
        })
            .then((response) => response.json())
            .then((resp) => {
                if (!resp.success || !resp.data) {
                    return "";
                } else {
                    let data = decompress_story(resp.data.data)
                    return {
                        name: slot,
                        data: data
                    };
                }
            })
            .catch((error) => {
                console.error('Error:', error);
            });
    }

    let netsaveslotlabels = []
    if (is_using_kcpp_with_savedatafile()) {
        //grab saves
        netsaveslotlabels = fetch(apply_proxy_url(custom_kobold_endpoint + koboldcpp_savedata_list_endpoint), {
            method: 'POST', // or 'PUT'
            headers: get_kobold_header(),
        })
            .then((response) => response.json())
            .then((data) => {
                return Promise.all(data.filter(name => !!name).map(fetchDataForSlot))
            })
            .catch((error) => {
                console.error('Error:', error);
            });
    }

    let netSaveNames = await netsaveslotlabels
    if (netSaveNames.length > 0) {
        await Promise.all(netSaveNames.map(res => saveKLiteSaveToIndexDBIfNew(res.name, res.data)))
    }
}

let createSection = (containerElem, section, textOrElem) => {
    if (!!textOrElem && (textOrElem.length > 0 || textOrElem instanceof Element)) {
        let sectionContainer = document.createElement("span");
        sectionContainer.style = "width: 100%; display: flex; padding: 10px;";
        let sectionTitle = document.createElement("span"), sectionElem;
        sectionTitle.innerText = section;
        sectionTitle.style = "padding-right: 5px; font-weight: bold;"
        sectionContainer.appendChild(sectionTitle);
        if (textOrElem instanceof Element) {
            sectionElem = textOrElem
        }
        else if (Array.isArray(textOrElem)) {
            sectionElem = document.createElement("ul");
            textOrElem.forEach(listContent => {
                let listElem = document.createElement("li");
                let summaryOfKey = listContent.length > maxLengthForSection ? `${listContent.substr(0, halfMaxLengthForSection).trim()}...${listContent.substr(-halfMaxLengthForSection).trim()}` : listContent.trim();
                listElem.innerText = summaryOfKey
                if (listContent.length !== summaryOfKey.length) {
                    let isShown = false
                    listElem.onclick = () => {
                        isShown = !isShown
                        listElem.innerText = isShown ? listContent : summaryOfKey
                    }
                    listElem.title = "Click to show / hide full content"
                }
                sectionElem.appendChild(listElem)
            })
        }
        else {
            sectionElem = document.createElement("span");
            let summaryOfKey = textOrElem.length > maxLengthForSection ? `${textOrElem.substr(0, halfMaxLengthForSection).trim()}...${textOrElem.substr(-halfMaxLengthForSection).trim()}` : textOrElem.trim();
            sectionElem.innerText = summaryOfKey
            if (textOrElem.length !== summaryOfKey.length) {
                let isShown = false
                sectionElem.onclick = () => {
                    isShown = !isShown
                    sectionElem.innerText = isShown ? textOrElem : summaryOfKey
                }
                sectionElem.title = "Click to show / hide full content"
            }
        }
        sectionContainer.appendChild(sectionElem);
        containerElem.appendChild(sectionContainer);
    }
}

let createDetailsContent = (name) => {
    let contents = document.createElement("div");
    contents.style.color = "white";
    contents.style.padding = "5px";
    let titleElem = document.createElement("span");
    titleElem.classList.add("popuptitletext");
    titleElem.innerText = name;
    titleElem.style.borderBottom = "solid";
    contents.appendChild(titleElem);
    return contents;
}

let createTextInputSection = (container, id, sectionName, placeholder, value = "") => {
    let input = document.createElement("input")
    input.id = id
    input.type = "text"
    input.placeholder = placeholder
    input.value = value
    input.style.width = "inherit"
    createSection(container, sectionName, input)
}

let createCheckboxInputSection = (container, id, sectionName, value = false) => {
    let input = document.createElement("input")
    input.id = id
    input.type = "checkbox"
    input.checked = value
    createSection(container, sectionName, input)
}

let createNumberInputSection = (container, id, sectionName, value = "", validation = undefined) => {
    let input = document.createElement("input")
    input.id = id
    input.type = "number"
    input.value = value
    input.style.width = "inherit"
    if (!!validation) {
        input.lastInput = input.value
        input.addEventListener("input", () => {
            if (validation(input.value)) {
                input.lastInput = input.value
            }
            else {
                input.value = input.lastInput
            }
        })
    }
    createSection(container, sectionName, input)
}

let createButtonInputSection = (container, id, sectionName, buttonText, clickHandler = undefined) => {
    let input = document.createElement("button")
    input.id = id
    input.type = "button"
    input.classList.add("btn", "btn-primary")
    input.textContent = buttonText
    input.addEventListener("click", (e) => {
        if (!!clickHandler) {
            clickHandler(e)
        }
    })
    createSection(container, sectionName, input)
}

indexeddb_load("remoteDataSettings").then(data => {
    if (data === undefined) {
        indexeddb_save("remoteDataSettings", JSON.stringify({
            remoteDataStorageUrl: "",
            autosaveName: "Autosave",
            autosaveMaxNumber: 1,
            autosaveRemoteSync: false
        }))
    }
})

let controlRemoteDataStore = async () => {
    let remoteDataSettings = JSON.parse(await indexeddb_load("remoteDataSettings"))

    let contents = createDetailsContent("Remote KCPP settings")
    createTextInputSection(contents, "remoteDataStorageUrl", "KCPP URL to use", "Leave blank to use the default - If changed, please reload the page.", remoteDataSettings?.remoteDataStorageUrl)
    createTextInputSection(contents, "autosaveName", "Name to autosave to", "Leave blank to use the default (Autosave)", remoteDataSettings?.autosaveName)
    createNumberInputSection(contents, "autosaveMaxNumber", "Max number of autosaves (zero means autosaving is disabled)", remoteDataSettings?.autosaveMaxNumber, (v) => /^\d{1,2}$/.test(v))
    createCheckboxInputSection(contents, "autosaveRemoteSync", "Sync autosaves with server", remoteDataSettings?.autosaveRemoteSync)
    createSection(contents, "Note", "Autosaves on the server are not encrypted and will be overwritten. Be sure when you enable the remote sync setting.")

    popupUtils.reset().title("Control Options").content(contents).css("min-height", "50%").css("min-width", "50%").button("Back", () => showCharacterList(undefined, false, true)).button("Save", async () => {
        let data = {
            remoteDataStorageUrl: document.querySelector("#remoteDataStorageUrl").value,
            autosaveName: document.querySelector("#autosaveName").value,
            autosaveMaxNumber: document.querySelector("#autosaveMaxNumber").value,
            autosaveRemoteSync: document.querySelector("#autosaveRemoteSync").checked
        }
        popupUtils.reset()
        await indexeddb_save("remoteDataSettings", JSON.stringify(data))
        if (data.autosaveRemoteSync) {
            lastEndpointValidatedForRemoteSaving = null;
            await validateRemoteDataEndpoint();
            let autosaveNames = allCharacterNames.filter(data => data?.type === "Autosave").map(data => data.name)
            for (let i = 0; i < autosaveNames.length; i++) {
                await syncAutosave(autosaveNames[i])
            }
        }
    }).show()
}

// Helper strings for lorebook / WI entries (used by tile click handlers)
let lorebookEntryToString = (entry) => {
    return `Primary: ${[...entry?.keys].join(", ")}\nSecondary: ${[...entry?.secondary_keys].join(",")}`;
}
let wiEntryToString = (entry) => {
    return `Primary: ${entry?.key}\nSecondary: ${entry?.keysecondary}`;
}

let getScenariosAndLegacyServerSaves = async () => {
    preview_temp_scenario = () => {

        popupUtils.reset()
        try {
            let { memory, prompt, tempmemory, worldinfo, chatname, chatopponent, AI_portrait } = temp_scenario;
            contents = createDetailsContent(temp_scenario.title);
            let image = AI_portrait || temp_scenario?.image
            if (!!image) {
                let imageContainer = document.createElement("span"), imageElem = document.createElement("img");
                imageElem.src = image;
                imageElem.style = "height: 30%; width: 30%; border-radius: 10px;"
                imageContainer.style = "width: 100%; display: flex; justify-content: space-around; padding: 10px;";
                imageContainer.appendChild(imageElem);
                contents.appendChild(imageContainer);
            }
            if (!!chatname) {
                createSection(contents, "User", chatname);
            }
            if (!!chatopponent) {
                createSection(contents, "Characters", chatopponent.split("||$||"));
            }
            createSection(contents, "Characters", memory);
            createSection(contents, "Memory", memory);
            createSection(contents, "Temporary memory", tempmemory);
            createSection(contents, "First message", prompt);
            createSection(contents, "World info", worldinfo?.map(entry => {
                return wiEntryToString(entry);
            }));

            popupUtils.reset().title("Scenario Options").content(contents).css("min-height", "50%").css("min-width", "50%").button("Back", () => showCharacterList(undefined, false, true)).button("Load scenario", async () => {
                popupUtils.reset()
                confirm_scenario_verify(() => {
                    hide_popups();
                    complete_load_scenario();
                    temp_scenario = null;
                })
            }).show()
        }
        catch (e) {
            handleError(e)
        }
    }

    if (is_using_kcpp_with_server_saving()) {
        // Clean up scenario DB and the scenario dropdown options
        scenario_db = scenario_db.filter(scenario => !(scenario?.serverSave === true))
        Array.from(scenarioDropdown.children).filter(elem => !/^\d+$/.test(elem.value)).forEach(elem => elem.remove())
        serverSideTypes = []

        await new Promise((resolve) => promptForAdminPassword(resolve));

        let saves = await getServerSaves()
        for (save in saves) {
            if (!!saves[save].name && saves[save]?.typeName !== "Manager" && saves[save]?.typeName !== "ThumbnailBlock") {
                let name = saves[save].name, isPublic = saves[save].isPublic, isEncrypted = saves[save].isEncrypted
                let displayText = `${name} ${!!isPublic ? "(Public)" : "(Private)"} ${!!isEncrypted ? "🔒" : ""}`
                let typeName = saves[save].typeName
                let scenario = {
                    title: displayText,
                    desc: displayText,
                    serverSave: true,
                    serverSaveData: saves[save],
                    serverSaveTypeName: typeName
                }

                if (!!saves[save]?.previewContent) {
                    scenario.image = saves[save]?.previewContent,
                        scenario.image_aspect = 1
                }
                scenario_db.push(scenario)
            }
        }
    }

    let scenarios = [];
    for (let i = 0; i < scenario_sources.length; ++i) {
        scenarios.push({
            name: scenario_sources[i].name,
            handler: () => {
                popupUtils.reset()
                import_scenario(scenario_sources[i])
            }
        })
    }

    for (let i = 0; i < scenario_db.length; ++i) {
        let curr = scenario_db[i];
        scenarios.push({
            name: curr.title,
            handler: async () => {
                temp_scenario = curr
                preview_temp_scenario()
            },
            thumbnail: curr?.image
        })
    }

    return scenarios
}

window.loadByCharacterNameIntoWI = async (name) => {
    let charData = await getCharacterData(name)
    let wiToAdd = importCharacterCardAsWIInternal(charData.data);
    wiToAdd.forEach(wi => wi.folder = name)
    current_wi = current_wi.filter(wi => wi?.folder !== name)
    current_wi.push(...wiToAdd)
    let chatMode = localsettings.opmode == 3 || (localsettings.opmode == 4 && localsettings.inject_chatnames_instruct)
    let isNameAlreadyInScene = (nameToCheck) => (localsettings?.chatname == nameToCheck || localsettings.chatopponent.split("||$||").includes(nameToCheck))
    if (chatMode && !isNameAlreadyInScene(name)) {
        localsettings.chatopponent += `||$||${name}`
    }
}

let cleanupAllCharacterList = async () => {
    await Promise.all(allCharacterNames.map(async char => { 
        return { 
            id: char.id,
            name: char.name, 
            valid: doesObjectHaveKeys(await getCharacterData(char.id || char.name, true)) 
        } 
    })).then(rows => rows.forEach(data => { 
        if (!data.valid) removeLibraryMetaByName(data.name)
    }))
}

const LIBRARY_UPLOAD_READ_POLICY_BY_EXTENSION = Object.freeze({
    ".png": { readText: false, readArrayBuffer: true, readDataUrl: false },
    ".webp": { readText: false, readArrayBuffer: true, readDataUrl: false },
    ".txt": { readText: false, readArrayBuffer: true, readDataUrl: false },
    ".pdf": { readText: false, readArrayBuffer: true, readDataUrl: false },
    ".json": { readText: true, readArrayBuffer: false, readDataUrl: false },
})

const LIBRARY_UPLOAD_DEFAULT_READ_POLICY = Object.freeze({ readText: true, readArrayBuffer: false, readDataUrl: false })

let parseUploadFileNameAndExtension = (fileLike) => {
    let fileNameWithExt = `${fileLike?.name || ""}`
    let extPos = fileNameWithExt.lastIndexOf(".")
    if (extPos <= 0) {
        return {
            fileName: fileNameWithExt,
            ext: "",
        }
    }
    return {
        fileName: fileNameWithExt.substring(0, extPos),
        ext: fileNameWithExt.substring(extPos).toLowerCase(),
    }
}

let resolveLibraryUploadReadPolicy = (extension, readPolicyByExtension = LIBRARY_UPLOAD_READ_POLICY_BY_EXTENSION) => {
    let normalizedExt = `${extension || ""}`.toLowerCase()
    return Object.assign({}, LIBRARY_UPLOAD_DEFAULT_READ_POLICY, readPolicyByExtension?.[normalizedExt] || {})
}

let readFileWithReaderMode = (file, readMode) => {
    return new Promise((resolve, reject) => {
        let reader = new FileReader()
        let cleanupReader = () => {
            if (!reader) {
                return
            }
            reader.onload = null
            reader.onerror = null
            reader.onabort = null
            try {
                reader.abort()
            }
            catch (_e) {
            }
            reader = undefined
        }
        reader.onload = () => {
            let result = reader?.result
            cleanupReader()
            resolve(result)
        }
        reader.onerror = () => {
            let err = reader?.error || new Error("Could not read local file")
            cleanupReader()
            reject(err)
        }
        reader.onabort = () => {
            cleanupReader()
            reject(new Error("File read aborted"))
        }

        if (readMode === "arrayBuffer") {
            reader.readAsArrayBuffer(file)
            return
        }
        if (readMode === "dataUrl") {
            reader.readAsDataURL(file)
            return
        }
        reader.readAsText(file)
    })
}

let buildUploadReadResult = async (file, readPolicy) => {
    let { fileName, ext } = parseUploadFileNameAndExtension(file)
    let result = {
        file,
        fileName,
        ext,
        plaintext: undefined,
        dataArr: undefined,
        content: undefined,
    }

    if (!!readPolicy.readText) {
        result.plaintext = await readFileWithReaderMode(file, "text")
    }
    if (!!readPolicy.readArrayBuffer) {
        result.dataArr = await readFileWithReaderMode(file, "arrayBuffer")
    }
    if (!!readPolicy.readDataUrl) {
        result.content = await readFileWithReaderMode(file, "dataUrl")
    }

    return result
}

let releaseUploadReadResult = (result) => {
    if (!result || typeof result !== "object") {
        return
    }
    result.plaintext = undefined
    result.dataArr = undefined
    result.content = undefined
    result.file = undefined
}

let fileInputToFilesExtensionAware = async (files, fileCallback, options = {}) => {
    let rows = [...(files || [])].filter(file => !!file)
    if (rows.length === 0) {
        return
    }

    let callback = typeof fileCallback === "function" ? fileCallback : () => {}
    let readPolicyByExtension = options?.readPolicyByExtension || LIBRARY_UPLOAD_READ_POLICY_BY_EXTENSION
    let concurrencyLimit = Math.max(1, Number(options?.concurrencyLimit) || LIBRARY_UPLOAD_CONCURRENCY_LIMIT)
    let completedCount = 0

    await runWithConcurrencyLimit(rows, concurrencyLimit, async (file, currentIndex, totalCount) => {
        let result = undefined
        try {
            let readPolicy = resolveLibraryUploadReadPolicy(parseUploadFileNameAndExtension(file).ext, readPolicyByExtension)
            result = await buildUploadReadResult(file, readPolicy)
            await Promise.resolve(callback(result, { currentIndex, totalCount, completedCount }))
        }
        catch (e) {
            console.error(e)
            let { fileName } = parseUploadFileNameAndExtension(file)
            handleError(`${fileName}: Failed to read import file`)
        }
        finally {
            releaseUploadReadResult(result)
            completedCount += 1
        }
    })
}

if (typeof window?.fileInputToFiles === "function" && !window?.libraryFileInputOverrideInstalled) {
    window.libraryFileInputOverrideInstalled = true
    window.fileInputToFiles = (files, fileCallback, options = {}) => fileInputToFilesExtensionAware(files, fileCallback, options)
}

let managerUploadHandler = async function (result, waitingText = undefined) {
    let { fileName, ext, plaintext, dataArr } = result;
    let normalizedExt = `${ext || ""}`.toLowerCase()
    waitingToast.setText(waitingText || `Loading data ${fileName}`)
    waitingToast.show()
    try {
        if (normalizedExt === ".png") {
            let arr = new Uint8Array(dataArr)
            let res = convertTavernPng(arr, fileName)
            if (res === null) {
                waitingToast.hide()
                handleError(`${fileName}: PNG is not valid`)
                return false
            }
            let didSavePng = true
            if (typeof res?.__savePromise?.then === "function") {
                didSavePng = await res.__savePromise
            }
            if (didSavePng === false) {
                throw new Error("PNG save failed")
            }
        }
        else if (normalizedExt === ".webp") {
            let arr = new Uint8Array(dataArr)
            let res = getTavernExifJSON(arr, fileName)
            if (res === null) {
                waitingToast.hide()
                handleError(`${fileName}: WEBP is not valid`)
                return false
            }
            let didSaveWebp = true
            if (typeof res?.__savePromise?.then === "function") {
                didSaveWebp = await res.__savePromise
            }
            if (didSaveWebp === false) {
                throw new Error("WEBP save failed")
            }
        }
        else if (normalizedExt === ".txt") {
            let arr = new Uint8Array(dataArr)
            let didSaveDocument = await Promise.resolve(saveDocumentToIndexDB(fileName, arr, "text/plain"))
            if (didSaveDocument === false) {
                throw new Error("Text document save failed")
            }
        }
        else if (normalizedExt === ".pdf") {
            let arr = new Uint8Array(dataArr)
            let didSaveDocument = await Promise.resolve(saveDocumentToIndexDB(fileName, arr, "application/pdf"))
            if (didSaveDocument === false) {
                throw new Error("PDF document save failed")
            }
        }
        else {
            let data = JSON.parse(plaintext);
            let originalJson = data
            if (is_kai_json(data) && !data?.scenarioVersion) {
                // Handle as a regular KLite save
                await Promise.resolve(saveKLiteSaveToIndexDB(fileName, data))
            }
            else {
                let wiToAdd = data, has_tav_wi_check = has_tavern_wi_check(wiToAdd), wiName = fileName;
                // A character card: a name plus some card text. Older "Download all" archives hold characters
                // without a portrait as the bare card object; one with an empty description and personality
                // (e.g. only a first message) must still restore as a character.
                let checkForIfCharData = (node) => !node.scenarioVersion && (!!node?.name && ((!!node?.description || !!node?.personality || !!node?.first_mes || !!node?.scenario || !!node?.mes_example) || (node.spec == "chara_card_v2" || node.spec == "chara_card_v3")))
                if (!!data?.data) {
                    let nestedData = data.data
                    if (checkForIfCharData(nestedData)) {
                        data = nestedData
                    }
                }
                if (checkForIfCharData(data)) {
                    let didSaveCharacter = await Promise.resolve(saveCharacterDataToIndexDB(undefined, data, fileName))
                    if (didSaveCharacter === false) {
                        throw new Error("Character save failed")
                    }
                }
                else {
                    if (has_tav_wi_check) {
                        if (wiToAdd?.name !== undefined && wiToAdd.name.trim().length > 0) {
                            wiName = wiToAdd.name
                        }
                        wiToAdd = load_tavern_wi(wiToAdd);
                        if (wiToAdd && wiToAdd.length > 0) {
                            wiToAdd.forEach(wi => wi.wigroup = wiName.replace("'", ""))
                        }
                    }
                    else {
                        try {
                            let hasNoGeneralWI = wiToAdd.length === 0 || wiToAdd.find(wi => wi?.wigroup === undefined || wi.wigroup.trim() === null || wi.wigroup === "" || wi.wigroup === "General") === undefined;
                            if (hasNoGeneralWI) {
                                let wiAllHaveSameGroup = wiToAdd.find((e, p, a) => a.find(c => c?.wigroup !== e.wigroup)) === undefined
                                if (wiAllHaveSameGroup) {
                                    wiName = wiToAdd[0].wigroup
                                }
                            }
                        }
                        catch (e) {
                            console.error(e)
                        }
                    }
                    if (Array.isArray(wiToAdd)) {
                        wiToAdd = wiToAdd.filter(wi => wi?.key !== undefined)
                        if (wiToAdd.length > 0) {
                            let didSaveLorebook = await Promise.resolve(saveLorebookToIndexDB(wiName, wiToAdd, originalJson))
                            if (didSaveLorebook === false) {
                                throw new Error("Lorebook save failed")
                            }
                        }
                    }
                    else {
                        waitingToast.hide()
                        handleError(`${fileName}: JSON does not contain WI or lorebook`)
                        return false
                    }
                }
            }
        }
        return true
    }
    catch (e) {
        waitingToast.hide()
        console.error(e)
        if (normalizedExt === ".json") {
            handleError(`${fileName}: Failed to parse JSON`)
        }
        else {
            handleError(`${fileName}: Failed to import file`)
        }
        return false
    }
}

let maxLengthForSection = 500, halfMaxLengthForSection = Math.floor(maxLengthForSection / 2);
let libraryChangesOccurred = false;
window.pending_library_upload = false

let getCharacterMetaByName = (name) => {
    return (allCharacterNames || []).find(meta => meta?.name === name)
}

let isCharacterFavorite = (name) => {
    return !!getCharacterMetaByName(name)?.favorite
}

let toggleCharacterFavorite = async (name) => {
    let target = getCharacterMetaByName(name)
    if (!target) {
        return false
    }
    target.favorite = !target.favorite
    libraryChangesOccurred = true
    await updateCharacterListFromAll()
    return !!target.favorite
}

const QUICK_START_SELECTION_CONFIG = {
    save: {
        label: "Save",
        itemType: "Save",
        isMulti: false,
        initialSection: "Saves",
        helpText: "Optional. Loads the selected save first and uses it as the starting story state."
    },
    mainCharacter: {
        label: "Main character",
        itemType: "Character",
        isMulti: false,
        initialSection: "Characters",
        helpText: "Optional. Loads this character after the save. Used for character intros and scene setup."
    },
    additionalCharacters: {
        label: "Additional characters",
        itemType: "Character",
        isMulti: true,
        initialSection: "Characters",
        helpText: "Optional. Adds selected characters as world info entries without replacing the main character."
    },
    playerCharacter: {
        label: "Player character",
        itemType: "Character",
        isMulti: false,
        initialSection: "Characters",
        helpText: "Optional. Sets your player name from this character, then adds that character as world info."
    },
    worldInfo: {
        label: "World info",
        itemType: "World Info",
        isMulti: true,
        initialSection: "World Info",
        helpText: "Optional. Loads selected world info or lorebook entries at the end of Quick Start."
    }
}

let quickStartSelection = {
    save: null,
    mainCharacter: null,
    additionalCharacters: [],
    playerCharacter: null,
    worldInfo: []
}

window.quickStartLibrarySelectionContext = null

let getQuickStartSelectionForRole = (role) => {
    if (!Object.prototype.hasOwnProperty.call(quickStartSelection, role)) {
        return []
    }
    let value = quickStartSelection[role]
    return Array.isArray(value) ? [...value] : (!!value ? [value] : [])
}

let isQuickStartNameSelected = (role, name) => {
    return getQuickStartSelectionForRole(role).includes(name)
}

let clearQuickStartSelectionForRole = (role) => {
    let config = QUICK_START_SELECTION_CONFIG[role]
    if (!config) {
        return
    }
    quickStartSelection[role] = config.isMulti ? [] : null
}

let clearAllQuickStartSelections = () => {
    Object.keys(QUICK_START_SELECTION_CONFIG).forEach(role => clearQuickStartSelectionForRole(role))
    window.eso.extensions.getByType(EsoExtensionType.QUICK_START).forEach(ext => ext.clear())
}

let toggleQuickStartSelectionForRole = (role, name) => {
    let config = QUICK_START_SELECTION_CONFIG[role]
    if (!config) {
        return false
    }

    if (config.isMulti) {
        let current = getQuickStartSelectionForRole(role)
        if (current.includes(name)) {
            quickStartSelection[role] = current.filter(curr => curr !== name)
            return false
        }
        current.push(name)
        quickStartSelection[role] = current
        return true
    }

    if (quickStartSelection[role] === name) {
        quickStartSelection[role] = null
        return false
    }
    quickStartSelection[role] = name
    return true
}

let doesQuickStartHaveSelections = () => {
    return Object.keys(QUICK_START_SELECTION_CONFIG).some(role => getQuickStartSelectionForRole(role).length > 0)
        || window.eso.extensions.getByType(EsoExtensionType.QUICK_START).some(ext => ext.hasSelection())
}

let loadWorldInfoFromLibraryByName = async (name) => {
    let charData = await getCharacterData(name)
    let wiToAdd = charData?.data
    if (!Array.isArray(wiToAdd)) {
        return false
    }
    current_wi = current_wi.filter(wi => wi?.folder !== name)
    current_wi.push(...wiToAdd)
    return true
}

let loadLibraryEntryByName = async (name, entryTypeName, loader) => {
    try {
        let charData = await getCharacterData(name)
        if (!doesObjectHaveKeys(charData) || charData?.data === undefined || charData?.data === null) {
            throw new Error("Missing library payload")
        }
        await Promise.resolve(loader(charData.data, charData))
        return true
    }
    catch (e) {
        console.error(e)
        waitingToast.hide()
        handleError(`Could not load ${entryTypeName}: ${name}`)
        return false
    }
}

let loadLibraryPayload = async (entryTypeName, label, payload, loader) => {
    try {
        if (payload === undefined || payload === null || (typeof payload === "object" && !Array.isArray(payload) && Object.keys(payload).length === 0)) {
            throw new Error("Missing library payload")
        }
        await Promise.resolve(loader(payload))
        return true
    }
    catch (e) {
        console.error(e)
        waitingToast.hide()
        handleError(`Could not load ${entryTypeName}: ${label}`)
        return false
    }
}

let deleteLibraryEntryByMeta = async (metaLike, entryTypeName = "entry") => {
    let entryName = `${metaLike?.name || ""}`.trim()
    let entryId = `${metaLike?.id || ""}`.trim()
    let storageKey = getCharacterStorageKeyForMeta(metaLike, entryName || "Untitled")
    let remoteFilename = getRemoteManagerFilenameForMeta(metaLike, entryName)
    let nextEntries = (allCharacterNames || []).filter(meta => {
        if (entryId !== "") {
            return `${meta?.id || ""}` !== entryId
        }
        return normalizeLibraryStorageName(meta?.name) !== normalizeLibraryStorageName(entryName)
    })

    try {
        if (is_using_kcpp_with_server_saving()) {
            await new Promise(resolve => promptForAdminPassword(resolve))
            let remoteEndpoint = await getRemoteDataEndpoint()
            waitingToast.setText(`Deleting ${entryTypeName} on server`)
            waitingToast.show()
            try {
                await removeFileFromServer(remoteEndpoint, remoteFilename, true)
            }
            catch (e) {
                let text = `${e || ""}`.toLowerCase()
                if (!(text.includes("does not exists") || text.includes("does not exist"))) {
                    throw e
                }
            }

            let remoteSyncState = await loadRemoteSyncState()
            let savePasswordData = await new Promise(resolve => promptForSavePassword(resolve))
            let savePassword = `${savePasswordData?.password || ""}`.trim()
            let metadataMustBeEncrypted = !!savePasswordData?.isEncrypted
            if (metadataMustBeEncrypted && savePassword === "") {
                throw new Error("Save password is required to persist encrypted metadata")
            }

            let managerMetadataPayload = await buildManagerMetadataPayloadForEntries(nextEntries)
            let metadataPayload = JSON.stringify(managerMetadataPayload)
            if (metadataMustBeEncrypted) {
                metadataPayload = await encrypt(savePassword, metadataPayload, "Encrypting library metadata")
            }

            await upsertRemoteManagerDataFile(remoteEndpoint, {
                filename: "allCharacterMetadata",
                data: metadataPayload,
                isEncrypted: metadataMustBeEncrypted ? "1" : "0",
                group: null,
                type: "Manager",
                thumbnail: null
            })

            delete remoteSyncState.itemHashes[remoteFilename]
            remoteSyncState.metadataHash = await computeThumbnailHash(JSON.stringify(managerMetadataPayload)) || ""
            await saveRemoteSyncState(remoteSyncState)
        }

        libraryChangesOccurred = true
        allCharacterNames = nextEntries
        await indexeddb_save(storageKey)
        updateCharacterListFromAll()
        return true
    }
    catch (e) {
        console.error(e)
        handleError(`Could not delete ${entryTypeName}: ${entryName || remoteFilename}`)
        return false
    }
    finally {
        waitingToast.hide()
    }
}

let lastObjForRendering = undefined
let applyQuickStartSelection = async () => {
    if (!doesQuickStartHaveSelections()) {
        popupUtils.reset()
        return
    }

    waitingToast.setText("Applying Quick Start")
    waitingToast.show()

    let shouldRefreshManualWIChanges = false
    let nonFatalErrors = []

    try {
        let waitForRenderGametext = () => {
            let ogRender = render_gametext
            return {promise: new Promise(resolve => {
                render_gametext = (...args) => {
                    ogRender(...args)
                    render_gametext = ogRender
                    resolve()
                }
            }), ogRender};
        }
        if (lastObjForRendering !== undefined) {
            render_gametext = lastObjForRendering.ogRender
            lastObjForRendering = undefined
        }
        if (!!quickStartSelection.save) {
            try {
                let saveData = await getCharacterData(quickStartSelection.save)
                if (!!saveData?.data) {
                    try {
                        lastObjForRendering = waitForRenderGametext()
                        kai_json_load(saveData.data, false)
                        await lastObjForRendering.promise
                    }
                    finally {
                        render_gametext = lastObjForRendering.ogRender
                        lastObjForRendering = undefined
                    }                    
                }
            }
            catch (e) {
                nonFatalErrors.push(`Could not load save: ${quickStartSelection.save}`)
                console.error(e)
            }
        }

        if (!!quickStartSelection.mainCharacter) {
            try {
                let characterData = await getCharacterData(quickStartSelection.mainCharacter)
                if (!!characterData?.data) {
                    try {
                        lastObjForRendering= waitForRenderGametext()
                        load_tavern_obj(characterData.data)
                        await lastObjForRendering.promise
                    }
                    finally {
                        render_gametext = lastObjForRendering.ogRender
                        lastObjForRendering = undefined
                    }    
                }
            }
            catch (e) {
                nonFatalErrors.push(`Could not load main character: ${quickStartSelection.mainCharacter}`)
                console.error(e)
            }
        }

        for (let i = 0; i < quickStartSelection.additionalCharacters.length; i++) {
            let name = quickStartSelection.additionalCharacters[i]
            try {
                await window.loadByCharacterNameIntoWI(name)
                shouldRefreshManualWIChanges = true
            }
            catch (e) {
                nonFatalErrors.push(`Could not add additional character to WI: ${name}`)
                console.error(e)
            }
        }

        if (!!quickStartSelection.playerCharacter) {
            try {
                localsettings.chatname = quickStartSelection.playerCharacter
                await window.loadByCharacterNameIntoWI(quickStartSelection.playerCharacter)
                shouldRefreshManualWIChanges = true
            }
            catch (e) {
                nonFatalErrors.push(`Could not add player character to WI: ${quickStartSelection.playerCharacter}`)
                console.error(e)
            }
        }

        for (let i = 0; i < quickStartSelection.worldInfo.length; i++) {
            let name = quickStartSelection.worldInfo[i]
            try {
                let loaded = await loadWorldInfoFromLibraryByName(name)
                if (loaded) {
                    shouldRefreshManualWIChanges = true
                }
            }
            catch (e) {
                nonFatalErrors.push(`Could not load world info: ${name}`)
                console.error(e)
            }
        }

        if (shouldRefreshManualWIChanges) {
            try {
                update_for_sidepanel()
                render_gametext(true)
            }
            catch (e) {
                console.error(e)
            }
        }

        let quickStartExtensions = window.eso.extensions.getByType(EsoExtensionType.QUICK_START).filter(ext => ext.hasSelection())
        for (let ext of quickStartExtensions) {
            ext.clearErrors();
            await ext.apply();
            if (ext.getErrors().length > 0) {
                nonFatalErrors.push(...ext.getErrors().map(e => `${ext.getLabel() || ext.getId()}: ${e?.message || e}`))
            }
        }
    }
    finally {
        waitingToast.hide()
        popupUtils.reset()
        if (libraryChangesOccurred && is_using_kcpp_with_server_saving()) {
            libraryChangesOccurred = false
            msgboxYesNo("Changes were made to the library. Would you like to sync to the server now?", "Library",
                () => { 
                    putAllCharacterManagerData() 
                },
                null)
        }
    }

    if (nonFatalErrors.length > 0) {
        handleError(nonFatalErrors.join("\n"))
    }
}

let openLibraryForQuickStartRole = (role) => {
    let roleConfig = QUICK_START_SELECTION_CONFIG[role]
    if (!roleConfig) {
        return
    }
    window.quickStartLibrarySelectionContext = {
        role,
        itemType: roleConfig.itemType,
        initialSection: roleConfig.initialSection
    }
    showCharacterList(undefined, true, true, window.quickStartLibrarySelectionContext)
}

let showQuickStartPopup = () => {
    let contents = createDetailsContent("Quick Start")

    let createQuickStartSection = (sectionLabel, helpText, contentElem) => {
        let sectionContainer = document.createElement("div")
        sectionContainer.style = "width: 100%; display: flex; flex-direction: column; padding: 10px; gap: 8px;"

        let headerRow = document.createElement("div")
        headerRow.style = "display: flex; align-items: center; gap: 8px;"

        let titleElem = document.createElement("span")
        titleElem.innerText = sectionLabel
        titleElem.style = "font-weight: bold;"
        headerRow.appendChild(titleElem)

        let helpElem = document.createElement("span")
        helpElem.classList.add("helpicon")
        helpElem.innerText = "?"
        let helpTextElem = document.createElement("span")
        helpTextElem.classList.add("helptext")
        helpTextElem.innerText = helpText
        helpElem.appendChild(helpTextElem)
        headerRow.appendChild(helpElem)

        sectionContainer.appendChild(headerRow)
        sectionContainer.appendChild(contentElem)
        contents.appendChild(sectionContainer)
    }

    let createSelectionTile = (name, image = undefined, onClick = undefined) => {
        let tile = document.createElement("span")
        let tileText = document.createElement("b")
        tile.classList.add("containAndScaleImage", "tile", "quick_start_preview_tile")
        tile.style.backgroundImage = !!image ? image : "var(--img_esobold)"
        tile.title = name
        tileText.innerText = name
        tile.appendChild(tileText)
        if (!!onClick) {
            tile.addEventListener("click", onClick)
        }
        return tile
    }

    let createSelectionTilesPreview = (role) => {
        let selected = getQuickStartSelectionForRole(role)
        let tilesWrap = document.createElement("div")
        tilesWrap.classList.add("quick_start_preview_grid")

        if (selected.length === 0) {
            let noneTile = createSelectionTile("(none selected)", "url('/static/img/folder.svg')")
            noneTile.classList.add("quick_start_preview_tile_empty")
            tilesWrap.appendChild(noneTile)
            return tilesWrap
        }

        selected.forEach(name => {
            let meta = getCharacterMetaByName(name)
            let image = getMetaThumbnailUrl(meta)
            let tile = createSelectionTile(name, image, () => {
                toggleQuickStartSelectionForRole(role, name)
                showQuickStartPopup()
            })
            if (!image && (!!meta?.thumbnailHash || (meta?.thumbnailHash == undefined && !meta?.hasTriedFallbackThumbnailGen))) {
                hydrateTileThumbnail(tile, meta).catch(e => {
                    console.error(e)
                })
            }
            tile.title = `${name} (click to deselect)`
            tilesWrap.appendChild(tile)
        })

        return tilesWrap
    }

    let addChooserSection = (role, sectionLabel) => {
        let sectionWrap = document.createElement("div")
        sectionWrap.style.width = "100%"
        sectionWrap.style.display = "flex"
        sectionWrap.style.flexDirection = "column"
        sectionWrap.style.gap = "8px"

        let row = document.createElement("div")
        row.style.width = "100%"
        row.style.display = "flex"
        row.style.alignItems = "center"
        row.style.justifyContent = "space-between"
        row.style.gap = "10px"
        row.style.flexWrap = "wrap"

        let actions = document.createElement("div")
        actions.style.display = "flex"
        actions.style.gap = "10px"
        actions.style.flexWrap = "wrap"

        let chooseButton = document.createElement("button")
        chooseButton.type = "button"
        chooseButton.classList.add("btn", "btn-primary")
        chooseButton.textContent = "Select in Library"
        chooseButton.addEventListener("click", () => {
            popupUtils.reset()
            openLibraryForQuickStartRole(role)
        })
        actions.appendChild(chooseButton)

        let clearButton = document.createElement("button")
        clearButton.type = "button"
        clearButton.classList.add("btn", "btn-primary")
        clearButton.textContent = "Clear"
        clearButton.addEventListener("click", () => {
            clearQuickStartSelectionForRole(role)
            showQuickStartPopup()
        })
        actions.appendChild(clearButton)

        row.appendChild(actions)
        sectionWrap.appendChild(createSelectionTilesPreview(role))
        sectionWrap.appendChild(row)
        createQuickStartSection(sectionLabel, QUICK_START_SELECTION_CONFIG[role]?.helpText || "Select items from Library. Click selected tiles here to deselect.", sectionWrap)
    }

    let totalSelected = Object.keys(QUICK_START_SELECTION_CONFIG)
        .map(role => getQuickStartSelectionForRole(role).length)
        .reduce((sum, count) => sum + count, 0)
        + window.eso.extensions.getByType(EsoExtensionType.QUICK_START).filter(ext => ext.hasSelection()).length

    createSection(contents, "Note", "Selections are optional. Use Library to select / deselect items. You can import from Library and then return here.")
    createSection(contents, "Selected items", `${totalSelected}`)
    addChooserSection("save", "Base settings")
    addChooserSection("mainCharacter", "Main character (used for intro)")
    addChooserSection("additionalCharacters", "Additional characters in scene")
    addChooserSection("playerCharacter", "Player character")
    addChooserSection("worldInfo", "World info / lorebook entries")

    
    window.eso.extensions.getByType(EsoExtensionType.QUICK_START).forEach(ext => {
        let sectionWrap = document.createElement("div")
        sectionWrap.style.width = "100%"
        sectionWrap.style.display = "flex"
        sectionWrap.style.flexDirection = "column"
        sectionWrap.style.gap = "8px"
        sectionWrap.dataset.quickStartExtension = ext.id
        try {
            ext.render(sectionWrap, showQuickStartPopup)
        }
        catch (e) {
            console.error(e)
            return
        }
        createQuickStartSection(ext.label || ext.id, ext.helpText || "", sectionWrap)
    })

    popupUtils.reset().title("Quick Start").content(contents).css("min-height", "50%").css("min-width", "60%")
        .button("Confirm", async () => {
            popupUtils.reset()
            await applyQuickStartSelection()
        })
        .button("Clear all", () => {
            clearAllQuickStartSelections()
            showQuickStartPopup()
        })
        .button("Close", () => popupUtils.reset())
        .show()
}

window.showQuickStartPopup = showQuickStartPopup

// Navigate back to the Library, waiting for any pending background processing to finish first
let isWaitingToastVisible = () => {
    return !!window?.waitingToast?.waitingDiv && !window.waitingToast.waitingDiv.classList.contains("hidden")
}
let isLibraryLoadingPending = () => {
    return !!window?.pending_library_upload
        || !!window?.pending_encrypt
        || isWaitingToastVisible()
}

let scheduleLibraryReopenWhenReady = debounce(() => {
    if (isLibraryLoadingPending()) {
        scheduleLibraryReopenWhenReady()
        return
    }
    showCharacterList(undefined, false, true, window.quickStartLibrarySelectionContext)
}, 250)

let waitForLibraryAndShow = () => {
    scheduleLibraryReopenWhenReady()
}
let showCharacterList = async (event = undefined, serverLoad = false, isReturn = false, quickStartSelectionContext = undefined) => {
    // Still processing characters
    if (isLibraryLoadingPending())
    {
        handleError("Please wait - data is still being loaded")
        return
    }

    // Only reset change-tracking when opening fresh (not navigating back from a detail view)
    if (!isReturn) {
        libraryChangesOccurred = false
    }

    if (!!serverLoad)
    {
        await cleanupAllCharacterList()
        await loadAllCharacterManagerData()
    }

    await ensureLibraryThumbnailStores()

    if (!!quickStartSelectionContext) {
        window.quickStartLibrarySelectionContext = quickStartSelectionContext
    }
    let activeQuickStartSelectionContext = window.quickStartLibrarySelectionContext
    let isQuickStartSelectionMode = !!activeQuickStartSelectionContext

    let containers = []

    let applyQuickStartTileStyle = (tileElem, itemType, name) => {
        let tileLabel = tileElem.querySelector("b")
        let baseLabel = isCharacterFavorite(name) ? `★ ${name}` : name
        if (!isQuickStartSelectionMode || activeQuickStartSelectionContext?.itemType !== itemType) {
            tileElem.classList.remove("quick_start_selected")
            if (!!tileLabel) {
                tileLabel.innerText = baseLabel
            }
            return
        }

        if (isQuickStartNameSelected(activeQuickStartSelectionContext.role, name)) {
            tileElem.classList.add("quick_start_selected")
            if (!!tileLabel) {
                tileLabel.innerText = `✓ ${baseLabel}`
            }
            tileElem.title = `${name} (Selected)`
        } else {
            tileElem.classList.remove("quick_start_selected")
            if (!!tileLabel) {
                tileLabel.innerText = baseLabel
            }
            tileElem.title = name
        }
    }

    let refreshQuickStartTileStyles = () => {
        if (!isQuickStartSelectionMode) {
            return
        }
        let allTiles = [...document.querySelectorAll("#popupContainer .tile")]
        allTiles.forEach(tile => {
            let itemType = tile.dataset?.quickStartItemType
            let name = tile.dataset?.quickStartItemName
            if (!!itemType && !!name) {
                applyQuickStartTileStyle(tile, itemType, name)
            }
        })
    }

    let createIcon = (name, image) => {
        let charIcon = document.createElement("span");
        let charText = document.createElement("b");
        charIcon.classList.add("containAndScaleImage", "tile")
        charIcon.style.backgroundImage = !!image ? image : "var(--img_esobold)"
        if (!!image && image.startsWith("url(") && image.indexOf("/static/") !== -1) {
            let filterToUse = colourToCSSFilters(getThemeVars()["--theme_color_fg"]).filter;
            charIcon.style.filter = filterToUse;
        }
        charIcon.title = name
        charText.innerText = isCharacterFavorite(name) ? `★ ${name}` : name
        charIcon.appendChild(charText)
        return charIcon
    }
    let getContainerForType = (containerName, tooltip) => {
        let containerNameAsClass = containerName.replaceAll(/\s/g, "_")
        let existingContainer = containers.find(container => container.classList.contains(containerNameAsClass));
        if (!!existingContainer) {
            return existingContainer;
        }

        let container = document.createElement("div");
        container.classList.add("autoGrid")
        container.style.overflowX = "hidden"
        container.style.marginBottom = "10px"
        container.classList.add(containerNameAsClass)
        if (!!tooltip) {
            container.title = tooltip
        }
        containers.push(container)

        let charIcon = createIcon(containerName, "url('/static/img/folder.svg')")
        charIcon.classList.add("searchExclude", "library_section_header")
        container.appendChild(charIcon);
        return container
    }

    const TYPE_TOOLTIPS = {
        "Scenarios": "Scenarios are pre-built story setups you can load to start a new adventure. Drag and drop scenario files here.",
        "Character": "Character cards define AI personas with description, personality, and world info. Drag and drop character PNG/JSON files here.",
        "World Info": "World info and lorebooks contain lore entries that get injected into the context when triggered. Drag and drop JSON files here.",
        "Save": "Saves store the current story state including chat history and settings. Drag and drop save files here.",
        "Document": "Documents and PDFs are text files added to the knowledge base (TextDB). Drag and drop TXT/PDF files here.",
        "Autosave": "Autosaves are automatic periodic saves of your current session.",
        "All": "Shows all library items across every category. Drag and drop any supported files here.",
        "Bulk": "Bulk operations for managing all library data at once.",
        "Server options": "Options for syncing and controlling the remote KCPP server data store."
    }

    let promptUserForLocalFilesWithCompletion = (fileHandler, allowedTypes = [], multiple = false, onComplete = undefined) => {
        let picker = document.getElementById("tempfilepicker")
        if (!picker) {
            if (typeof onComplete === "function") {
                onComplete()
            }
            return
        }

        picker.accept = Array.isArray(allowedTypes) ? allowedTypes.join(",") : `${allowedTypes || ""}`
        picker.multiple = !!multiple ? true : undefined
        picker.onchange = async function (event) {
            let input = event.target
            let validFiles = [...(input?.files || [])].filter(file => file != null && file.name && file.name !== "")
            picker.value = ""

            if (validFiles.length === 0) {
                if (typeof onComplete === "function") {
                    onComplete()
                }
                return
            }

            window.pending_library_upload = true
            try {
                await fileInputToFilesExtensionAware(validFiles, async (result, progress) => {
                    await Promise.resolve(fileHandler(result, progress))
                }, {
                    concurrencyLimit: LIBRARY_UPLOAD_CONCURRENCY_LIMIT,
                })
            }
            finally {
                if (typeof onComplete === "function") {
                    onComplete()
                }
            }
        }
        picker.click()
    }

    // Open file upload dialog, mark a change, then return to the Library
    let openUploadDialog = () => {
        popupUtils.reset()
        promptUserForLocalFilesWithCompletion(async (result, progress) => {
            libraryChangesOccurred = true
            let waitingText = `Saving library item ${result.fileName} (${progress.currentIndex + 1}/${progress.totalCount})`
            await managerUploadHandler(result, waitingText)
        }, [".png", ".webp", ".json", ".txt", ".pdf"], true, () => {
            window.pending_library_upload = false
            waitForLibraryAndShow()
        })
    }

    // Open file upload dialog restricted to JSON scenario files
    let openScenarioUploadDialog = () => {
        popupUtils.reset()
        promptUserForLocalFilesWithCompletion(async (result) => {
            let { fileName, plaintext } = result
            try {
                let data = JSON.parse(plaintext)
                if (is_kai_json(data)) {
                    libraryChangesOccurred = true
                    await Promise.resolve(saveKLiteScenarioToIndexDB(fileName, data))
                } else {
                    handleError(`${fileName}: File is not a valid scenario save`)
                }
            } catch (e) {
                handleError(`${fileName}: Failed to parse JSON`)
            }
        }, [".json"], false, () => {
            window.pending_library_upload = false
            waitForLibraryAndShow()
        })
    }

    // Create a "+" add tile to prepend to each type container
    let createPlusTile = (tooltip, handler, label) => {
        let plusIcon = createIcon(label || "", "url('/static/img/plus.svg')")
        plusIcon.classList.add("searchExclude")
        plusIcon.title = tooltip || "Add item"
        plusIcon.addEventListener("click", handler)
        return plusIcon
    }

    let normalizeLibrarySearchTerm = (searchTerm) => {
        return `${searchTerm || ""}`.trim().toLowerCase()
    }

    let searchData = (searchTerm) => {
        let normalizedSearchTerm = normalizeLibrarySearchTerm(searchTerm)
        let visibleSections = [...document.querySelectorAll("#popupContainer div.autoGrid:not(.library_toolbar_row)")]
            .filter(elem => elem.dataset.hidden !== "true")
        try {
            visibleSections.forEach(container => {
                let paginatedType = getPaginatedTypeForContainer(container)
                if (!!paginatedType) {
                    let state = rebuildPaginatedSectionForSearch(paginatedType, normalizedSearchTerm)
                    container.style.display = normalizedSearchTerm !== "" && state.totalCount <= 0 ? "none" : "grid"
                    return
                }

                let visibleResultCount = applyNonPaginatedSearchFilter(container, normalizedSearchTerm)
                container.style.display = normalizedSearchTerm !== "" && visibleResultCount <= 0 ? "none" : "grid"
            })
            maybeLoadNextSectionPages()
        }
        catch (e) {
            console.error("Could not apply library search", e)
            visibleSections.forEach(elem => {
                elem.style.display = "grid"
                ;[...elem.querySelectorAll(".tile")].forEach(tile => {
                    if (!tile.classList.contains("searchExclude")) {
                        tile.style.display = "unset"
                    }
                })
            })
        }
    }

    let autosaveFromClick = async (name) => {
        let contents;
        try {
            let data = await syncAutosave(name);
            contents = createDetailsContent(name);
            data.forEach(autosave => {
                createButtonInputSection(contents, undefined, "Autosave", autosave.saveCreationDate, async () => {
                    popupUtils.reset()
                    await loadLibraryPayload("autosave", autosave?.saveCreationDate || name, autosave, (payload) => {
                        kai_json_load(payload, false)
                    })
                })
            })
        }
        catch (e) {
            console.error(e)
        }
        createButtonInputSection
        let favoriteLabel = isCharacterFavorite(name) ? "Unfavorite" : "Favorite"

        popupUtils.reset().title("Save Options").content(contents).css("min-height", "50%").css("min-width", "50%")
            .button("Back", () => waitForLibraryAndShow())
            .button("Delete autosave", async () => {
                popupUtils.reset()
                msgboxYesNo("Are you sure you wish to delete?", "Autosave manager", async () => {
                    libraryChangesOccurred = true
                    removeLibraryMetaByName(name)
                    removeAutosave(name)
                    waitForLibraryAndShow()
                })
            }).button("Close", () => popupUtils.reset()).show();
    }

    // Pre-create all section container shells (header icon only — content is lazy-loaded)
    const ALL_SECTION_TYPES = ["Character", "World Info", "Save", "Document", "Autosave", "Scenarios"]
    ALL_SECTION_TYPES.forEach(type => getContainerForType(type, TYPE_TOOLTIPS[type]))

    // Track which sections have already had their tiles built
    let loadedSections = new Set()
    let buildSectionContent = undefined

    const PAGINATED_LIBRARY_TYPES = ["Character", "World Info", "Save", "Document", "Autosave"]
    const PAGINATED_LIBRARY_TYPE_TO_CONTAINER_CLASS = {
        "Character": "Character",
        "World Info": "World_Info",
        "Save": "Save",
        "Document": "Document"
    }
    let sectionPaginationState = {}

    let getSectionSourceItems = (type, normalizedSearchTerm = "") => {
        let sourceItems = (allCharacterNames || []).filter(meta => getTypeFromAllCharacterData(meta) === type)
        if (normalizedSearchTerm !== "") {
            sourceItems = sourceItems.filter(meta => `${meta?.name || ""}`.toLowerCase().indexOf(normalizedSearchTerm) !== -1)
        }
        return sourceItems
    }

    let initializeSectionPaginationState = (type, normalizedSearchTerm = "") => {
        let sourceItems = getSectionSourceItems(type, normalizedSearchTerm)
        sectionPaginationState[type] = {
            loadedCount: 0,
            totalCount: sourceItems.length,
            sourceItems,
            searchTerm: normalizedSearchTerm
        }
        return sectionPaginationState[type]
    }

    let getSectionPaginationState = (type, normalizedSearchTerm = undefined) => {
        let resolvedSearchTerm = normalizedSearchTerm === undefined
            ? normalizeLibrarySearchTerm(searchInput?.value || "")
            : normalizedSearchTerm
        let state = sectionPaginationState[type]
        if (!state || state.searchTerm !== resolvedSearchTerm) {
            return initializeSectionPaginationState(type, resolvedSearchTerm)
        }
        if (!Array.isArray(state.sourceItems)) {
            state.sourceItems = getSectionSourceItems(type, resolvedSearchTerm)
        }
        state.totalCount = state.sourceItems.length
        return state
    }

    let getPaginatedTypeForContainer = (containerElem) => {
        for (let i = 0; i < PAGINATED_LIBRARY_TYPES.length; i++) {
            let type = PAGINATED_LIBRARY_TYPES[i]
            let className = PAGINATED_LIBRARY_TYPE_TO_CONTAINER_CLASS[type]
            if (!!className && containerElem?.classList?.contains(className)) {
                return type
            }
        }
        return undefined
    }

    let resetSectionContainerToHeader = (containerElem) => {
        while (containerElem?.children?.length > 1) {
            containerElem.removeChild(containerElem.lastChild)
        }
    }

    let rebuildPaginatedSectionForSearch = (type, normalizedSearchTerm = "") => {
        let container = getContainerForType(type, TYPE_TOOLTIPS[type])
        resetSectionContainerToHeader(container)
        let state = initializeSectionPaginationState(type, normalizedSearchTerm)
        state.loadedCount = buildSectionContent(type, 0, LIBRARY_PAGINATION_CHUNK_SIZE, false, state.sourceItems)
        return state
    }

    let applyNonPaginatedSearchFilter = (containerElem, normalizedSearchTerm = "") => {
        let nonHeaderTiles = [...containerElem.querySelectorAll(".tile")].filter(tile => !tile.classList.contains("searchExclude"))
        if (normalizedSearchTerm === "") {
            nonHeaderTiles.forEach(tile => tile.style.display = "unset")
            return nonHeaderTiles.length
        }
        let visibleResultCount = 0
        nonHeaderTiles.forEach(tile => {
            let doesMatch = !tile.title || tile.title.toLowerCase().indexOf(normalizedSearchTerm) !== -1
            tile.style.display = doesMatch ? "unset" : "none"
            if (doesMatch) {
                visibleResultCount += 1
            }
        })
        return visibleResultCount
    }

    let loadNextSectionPage = (type) => {
        let state = getSectionPaginationState(type)
        if (!state || typeof buildSectionContent !== "function") {
            return
        }
        if (state.loadedCount >= state.totalCount) {
            return
        }
        let renderedCount = buildSectionContent(type, state.loadedCount, LIBRARY_PAGINATION_CHUNK_SIZE, true, state.sourceItems)
        if (renderedCount <= 0) {
            state.loadedCount = state.totalCount
            return
        }
        state.loadedCount = Math.min(state.totalCount, state.loadedCount + renderedCount)
    }

    let getVisiblePaginatedTypes = () => {
        let isSearchActive = normalizeLibrarySearchTerm(searchInput?.value || "") !== ""
        return PAGINATED_LIBRARY_TYPES.filter(type => {
            if (isSearchActive && !PAGINATED_LIBRARY_TYPE_TO_CONTAINER_CLASS[type]) {
                return false
            }
            let container = getContainerForType(type, TYPE_TOOLTIPS[type])
            return container?.dataset?.hidden === "false" && container?.style?.display !== "none"
        })
    }

    let maybeLoadNextSectionPages = () => {
        let contentElem = popupUtils?.contentElem
        if (!contentElem || contentElem.scrollHeight <= 0) {
            return
        }
        let scrollRatio = (contentElem.scrollTop + contentElem.clientHeight) / contentElem.scrollHeight
        if (scrollRatio < LIBRARY_PAGINATION_SCROLL_THRESHOLD) {
            return
        }
        getVisiblePaginatedTypes().forEach(type => {
            loadNextSectionPage(type)
        })
    }

    // Helper: add plus tile(s) to a container (Autosave gets none)
    const NO_PLUS_TYPES = new Set(["Autosave"])
    let addPlusTilesToContainer = (container, typeName) => {
        if (NO_PLUS_TYPES.has(typeName)) return
        let headerIcon = container.firstChild
        if (typeName === "Character") {
            let uploadTile = createPlusTile("Import character from file", openUploadDialog, "Import")
            let createTile = createPlusTile("Create new character", () => { popupUtils.reset(); showCharacterCreator(); }, "Create New")
            if (headerIcon) {
                container.insertBefore(uploadTile, headerIcon.nextSibling)
                container.insertBefore(createTile, uploadTile.nextSibling)
            } else {
                container.appendChild(uploadTile)
                container.appendChild(createTile)
            }
        } else if (typeName === "Scenarios") {
            let importTile = createPlusTile("Import scenario from file", openScenarioUploadDialog, "Import")
            let saveTile = createPlusTile("Save current story as a custom scenario", () => {
                popupUtils.reset()
                inputBox("Enter a name for this custom scenario", "Save as Scenario", "", "Scenario name", () => {
                    let name = getInputBoxValue().trim()
                    if (!name) return
                    libraryChangesOccurred = true
                    let data = generate_savefile(true, true, true)
                    saveKLiteScenarioToIndexDB(name, data)
                    waitForLibraryAndShow()
                })
            }, "Save current")
            if (headerIcon) {
                container.insertBefore(importTile, headerIcon.nextSibling)
                container.insertBefore(saveTile, importTile.nextSibling)
            } else {
                container.appendChild(importTile)
                container.appendChild(saveTile)
            }
        } else if (typeName === "Save") {
            let importTile = createPlusTile("Import save from file", openUploadDialog, "Import")
            let saveTile = createPlusTile("Save current story to Library", () => {
                popupUtils.reset()
                inputBox("Enter a name for this save", "Save current", "", "Save name", () => {
                    let name = getInputBoxValue().trim()
                    if (!name) return
                    libraryChangesOccurred = true
                    let data = generate_savefile(true, true, true)
                    saveKLiteSaveToIndexDB(name, data)
                    waitForLibraryAndShow()
                })
            }, "Save current")
            let downloadTile = createPlusTile("Download current story as a file", () => { save_file_button() }, "Download current")
            if (headerIcon) {
                container.insertBefore(importTile, headerIcon.nextSibling)
                container.insertBefore(saveTile, importTile.nextSibling)
                container.insertBefore(downloadTile, saveTile.nextSibling)
            } else {
                container.appendChild(importTile)
                container.appendChild(saveTile)
                container.appendChild(downloadTile)
            }
        } else {
            let plusTile = createPlusTile(`Import ${typeName.toLowerCase()} from file`, openUploadDialog, "Import")
            if (headerIcon) {
                container.insertBefore(plusTile, headerIcon.nextSibling)
            } else {
                container.appendChild(plusTile)
            }
        }
    }

    // Build tiles for a standard allCharacterNames type (Character / World Info / Save / Document / Autosave)
    buildSectionContent = (type, startIndex = 0, maxCount = Number.MAX_SAFE_INTEGER, appendMode = false, sourceItems = undefined) => {
        let container = getContainerForType(type, TYPE_TOOLTIPS[type])
        if (!appendMode) {
            addPlusTilesToContainer(container, type)
        }
        let itemsToRender = Array.isArray(sourceItems) ? sourceItems : allCharacterNames
        let matchedIndex = 0
        let renderedCount = 0
        for (let i = 0; i < itemsToRender.length; i++) {
            let metadata = itemsToRender[i]
            if (!metadata || typeof metadata !== "object") {
                continue
            }
            let { name } = metadata
            let itemType = getTypeFromAllCharacterData(metadata)
            if (itemType !== type) continue
            if (matchedIndex < startIndex) {
                matchedIndex += 1
                continue
            }
            if (renderedCount >= maxCount) {
                break
            }
            matchedIndex += 1
            let image = getMetaThumbnailUrl(metadata)
            let charIcon = createIcon(name, image)
            if (!image && (!!metadata?.thumbnailHash || (metadata?.thumbnailHash == undefined && !metadata?.hasTriedFallbackThumbnailGen))) {
                hydrateTileThumbnail(charIcon, metadata).catch(e => {
                    console.error(e)
                })
            }
            charIcon.dataset.quickStartItemType = itemType
            charIcon.dataset.quickStartItemName = name
            applyQuickStartTileStyle(charIcon, itemType, name)
            charIcon.onclick = async () => {
                if (isQuickStartSelectionMode) {
                    if (activeQuickStartSelectionContext?.itemType !== itemType) {
                        handleError(`Please select from ${activeQuickStartSelectionContext?.initialSection || activeQuickStartSelectionContext?.itemType}`)
                        return
                    }
                    toggleQuickStartSelectionForRole(activeQuickStartSelectionContext.role, name)
                    refreshQuickStartTileStyles()
                    return
                }
                popupUtils.reset()
                if (itemType === "Character") {
                    let contents = document.createElement("span");
                    try {
                        let data = await getCharacterData(name), { image } = data;
                        let { description, first_mes, mes_example, alternate_greetings, character_book, tags, creator, creator_notes, personality } = (data)?.data;
                        contents = createDetailsContent(name);
                        if (!!image) {
                            let imageContainer = document.createElement("span"), imageElem = document.createElement("img");
                            imageElem.src = image;
                            imageElem.style = "height: 30%; width: 30%; border-radius: 10px;"
                            imageContainer.style = "width: 100%; display: flex; justify-content: space-around; padding: 10px;";
                            imageContainer.appendChild(imageElem);
                            contents.appendChild(imageContainer);
                        }
                        createSection(contents, "Creator", creator);
                        createSection(contents, "Tags", tags);
                        createSection(contents, "Creators notes", creator_notes);
                        createSection(contents, "Memory", description);
                        createSection(contents, "Temporary memory", formatExampleMessages(mes_example));
                        createSection(contents, "Alternative greetings", [first_mes, ...(alternate_greetings || [])]);
                        createSection(contents, "Personality", personality);
                        createSection(contents, "World info", character_book?.entries?.map(entry => {
                            return lorebookEntryToString(entry);
                        }));
                    }
                    catch (e) {
                        console.error(e)
                    }
                    let favoriteLabel = isCharacterFavorite(name) ? "Unfavorite" : "Favorite"

                    popupUtils.reset().title("Character Options").content(contents).css("min-height", "50%").css("min-width", "50%").button("Back", () => showCharacterList(undefined, false, true)).button("Load character", async () => {
                        popupUtils.reset()
                        await loadLibraryEntryByName(name, "character", (payload) => {
                            load_tavern_obj(payload)
                        })
                    }).button("Add character to WI", async () => {
                        popupUtils.reset()
                        await window.loadByCharacterNameIntoWI(name)
                    }).button("Add to TextDB", async () => {
                        popupUtils.reset()
                        let charData = await getCharacterData(name)
                        let wiToAdd = importCharacterCardAsWIInternal(charData.data);
                        importWIAsTextDB(name, wiToAdd)
                    }).button("Download character", async () => {
                        popupUtils.reset()
                        
                        let data = await getDownloadDataFromManager(name)
                        if (data !== null)
                        {
                            let { fileName, b64Url } = data
                            downloadB64URL(fileName, b64Url)
                        }
                    }).button(favoriteLabel, async () => {
                        popupUtils.reset()
                        await toggleCharacterFavorite(name)
                        showCharacterList(undefined, false, true)
                    }).button("Delete character", async () => {
                        popupUtils.reset()
                        msgboxYesNo("Are you sure you wish to delete?  This will remove the server data if it is stored there as well.", "Library", async () => {
                            let deleted = await deleteLibraryEntryByMeta(metadata, "character")
                            if (deleted) {
                                showCharacterList(undefined, false, true)
                            }
                        })
                    }).button("Close", () => popupUtils.reset()).show();
                }
                else if (itemType === "World Info") {
                    let contents = document.createElement("span");
                    try {
                        let data = await getCharacterData(name);
                        contents = createDetailsContent(name);
                        createSection(contents, "World info", data?.data?.map(entry => {
                            return wiEntryToString(entry);
                        }));
                    }
                    catch (e) {
                        console.error(e)
                    }
                    let favoriteLabel = isCharacterFavorite(name) ? "Unfavorite" : "Favorite"

                    popupUtils.reset().title("World Info Options").content(contents).css("min-height", "50%").css("min-width", "50%").button("Back", () => showCharacterList(undefined, false, true)).button("Add to WI", async () => {
                        popupUtils.reset()
                        let charData = await getCharacterData(name)
                        let wiToAdd = charData.data;
                        current_wi = current_wi.filter(wi => wi?.folder !== name)
                        current_wi.push(...wiToAdd)
                    }).button("Add to TextDB", async () => {
                        popupUtils.reset()
                        let charData = await getCharacterData(name)
                        let wiToAdd = charData.data;
                        importWIAsTextDB(name, wiToAdd)
                    }).button("Download world info", async () => {
                        popupUtils.reset()

                        let data = await getDownloadDataFromManager(name)
                        if (data !== null) {
                            let { fileName, b64Url } = data
                            downloadB64URL(fileName, b64Url)
                        }
                    }).button(favoriteLabel, async () => {
                        popupUtils.reset()
                        await toggleCharacterFavorite(name)
                        showCharacterList(undefined, false, true)
                    }).button("Delete world info", async () => {
                        popupUtils.reset()
                        msgboxYesNo("Are you sure you wish to delete?  This will remove the server data if it is stored there as well.", "Library", async () => {
                            let deleted = await deleteLibraryEntryByMeta(metadata, "world info")
                            if (deleted) {
                                showCharacterList(undefined, false, true)
                            }
                        })
                    }).button("Close", () => popupUtils.reset()).show();
                }
                else if (itemType === "Save") {
                    let contents = document.createElement("span");
                    try {
                        let data = await getCharacterData(name), { AI_portrait } = data;
                        let { memory, prompt, tempmemory, worldinfo } = (data)?.data, { chatname, chatopponent } = (data)?.data?.savedsettings;
                        contents = createDetailsContent(name);
                        if (!!AI_portrait) {
                            let imageContainer = document.createElement("span"), imageElem = document.createElement("img");
                            imageElem.src = AI_portrait;
                            imageElem.style = "height: 30%; width: 30%; border-radius: 10px;"
                            imageContainer.style = "width: 100%; display: flex; justify-content: space-around; padding: 10px;";
                            imageContainer.appendChild(imageElem);
                            contents.appendChild(imageContainer);
                        }
                        if (!!chatname) {
                            createSection(contents, "User", chatname);
                        }
                        if (!!chatopponent) {
                            createSection(contents, "Characters", chatopponent.split("||$||"));
                        }
                        createSection(contents, "Characters", memory);
                        createSection(contents, "Memory", memory);
                        createSection(contents, "Temporary memory", tempmemory);
                        createSection(contents, "First message", prompt);
                        createSection(contents, "World info", worldinfo?.map(entry => {
                            return wiEntryToString(entry);
                        }));
                    }
                    catch (e) {
                        console.error(e)
                    }
                    let favoriteLabel = isCharacterFavorite(name) ? "Unfavorite" : "Favorite"

                    popupUtils.reset().title("Save Options").content(contents).css("min-height", "50%").css("min-width", "50%").button("Back", () => showCharacterList(undefined, false, true)).button("Load save", async () => {
                        popupUtils.reset()
                        await loadLibraryEntryByName(name, "save", (payload) => {
                            kai_json_load(payload, false)
                        })
                    }).button("Overwrite save", async () => {
                        popupUtils.reset()
                        waitingToast.setText(`Overwriting data ${name}`)
                        waitingToast.show()
                        let data = generate_savefile(true, true, true);
                        saveKLiteSaveToIndexDB(name, data);
                    }).button("Download save", async () => {
                        popupUtils.reset()
                        let data = await getDownloadDataFromManager(name)
                        if (data !== null) {
                            let { fileName, b64Url } = data
                            downloadB64URL(fileName, b64Url)
                        }
                    }).button(favoriteLabel, async () => {
                        popupUtils.reset()
                        await toggleCharacterFavorite(name)
                        showCharacterList(undefined, false, true)
                    }).button("Delete save", async () => {
                        popupUtils.reset()
                        msgboxYesNo("Are you sure you wish to delete?  This will remove the server data if it is stored there as well.", "Library", async () => {
                            let deleted = await deleteLibraryEntryByMeta(metadata, "save")
                            if (deleted) {
                                showCharacterList(undefined, false, true)
                            }
                        })
                    }).button("Close", () => popupUtils.reset()).show();
                }
                else if (itemType === "Document") {
                    let contents = document.createElement("span");
                    contents = createDetailsContent(name);
                    let charData = await getCharacterData(name)
                    if (!doesObjectHaveKeys(charData)) {
                        waitingToast.hide()
                        handleError(`Could not open document: ${name}`)
                        return
                    }
                    let { extractedText } = charData;
                    createSection(contents, "Has text been extracted?", !!extractedText ? "True" : "False");
                    let favoriteLabel = isCharacterFavorite(name) ? "Unfavorite" : "Favorite"

                    popupUtils.reset().title("Document Options").content(contents).css("min-height", "50%").css("min-width", "50%").button("Back", () => showCharacterList(undefined, false, true)).button("Add to TextDB", async () => {
                        popupUtils.reset()
                        waitingToast.setText(`Extracting text to add to TextDB`)
                        waitingToast.show()
                        let charData = await getCharacterData(name)
                        if (!doesObjectHaveKeys(charData) || charData?.data === undefined) {
                            waitingToast.hide()
                            handleError(`Could not read document payload: ${name}`)
                            return
                        }
                        let { extractedText } = charData;
                        if (extractedText !== undefined) {
                            replaceDocumentFromTextDB(name, extractedText)
                        }
                        else {
                            let extractedText = await documentParser.extractTextFromB64(charData.data)
                            if (!!extractedText) {
                                charData.extractedText = extractedText
                                    await indexeddb_save(getCharacterStorageKeyForName(name), JSON.stringify(charData))
                                updateCharacterListFromAll()
                                replaceDocumentFromTextDB(name, extractedText)
                            }
                        }
                        waitingToast.hide()
                    }).button("Download document", async () => {
                        popupUtils.reset()
                        let data = await getDownloadDataFromManager(name)
                        if (data !== null) {
                            let { fileName, b64Url } = data
                            downloadB64URL(fileName, b64Url)
                        }
                    }).button(favoriteLabel, async () => {
                        popupUtils.reset()
                        await toggleCharacterFavorite(name)
                        showCharacterList(undefined, false, true)
                    }).button("Delete document", async () => {
                        popupUtils.reset()
                        msgboxYesNo("Are you sure you wish to delete?  This will remove the server data if it is stored there as well.", "Library", async () => {
                            let deleted = await deleteLibraryEntryByMeta(metadata, "document")
                            if (deleted) {
                                showCharacterList(undefined, false, true)
                            }
                        })
                    }).button("Close", () => popupUtils.reset()).show();
                }
                else if (itemType === "Autosave") {
                    autosaveFromClick(name)
                }
                else {
                    popupUtils.reset()
                }
            }
            container.appendChild(charIcon)
            renderedCount += 1
        }
        return renderedCount
    }

    // Builder: Autosave section (local tiles + optional server autosaves)
    let buildAutosaveTiles = async () => {
        let autosaveState = initializeSectionPaginationState("Autosave", "")
        autosaveState.loadedCount = buildSectionContent("Autosave", 0, LIBRARY_PAGINATION_CHUNK_SIZE, false, autosaveState.sourceItems)
        if (is_using_kcpp_with_server_saving()) {
            try {
                let autoSaves = await getServerSaves({ typeName: "Autosave" })
                let localAutosaveNames = allCharacterNames.filter(data => data?.type === "Autosave").map(data => data.name)
                Object.keys(autoSaves).filter(saveName => !localAutosaveNames.includes(saveName)).forEach(name => {
                    let charIcon = createIcon(name, undefined)
                    charIcon.onclick = () => autosaveFromClick(name)
                    getContainerForType("Autosave", TYPE_TOOLTIPS["Autosave"]).appendChild(charIcon)
                })
            }
            catch (e) {
                console.error("Could not get server autosaves", e)
            }
        }
    }

    // Builder: Scenarios section (fetches data on first view)
    let buildScenariosTiles = async () => {
        // Add plus tiles first
        addPlusTilesToContainer(getContainerForType("Scenarios", TYPE_TOOLTIPS["Scenarios"]), "Scenarios")

        let scenarios = await getScenariosAndLegacyServerSaves()
        let scenariosContainer = getContainerForType("Scenarios", TYPE_TOOLTIPS["Scenarios"])
        let addCustomScenarioTile = (charMeta) => {
            let { name } = charMeta
            let image = getMetaThumbnailUrl(charMeta)
            let icon = createIcon(name, image)
            if (!image && (!!charMeta?.thumbnailHash || (charMeta?.thumbnailHash == undefined && !charMeta?.hasTriedFallbackThumbnailGen))) {
                hydrateTileThumbnail(icon, charMeta).catch(e => {
                    console.error(e)
                })
            }
            icon.onclick = async () => {
                popupUtils.reset()
                let contents = document.createElement("span")
                try {
                    let charData = await getCharacterData(name)
                    let { AI_portrait } = charData
                    let { memory, prompt, tempmemory, worldinfo } = charData?.data || {}
                    let savedSettings = charData?.data?.savedsettings || {}
                    let { chatname, chatopponent } = savedSettings
                    contents = createDetailsContent(name)
                    if (!!AI_portrait) {
                        let imageContainer = document.createElement("span"), imageElem = document.createElement("img")
                        imageElem.src = AI_portrait
                        imageElem.style = "height: 30%; width: 30%; border-radius: 10px;"
                        imageContainer.style = "width: 100%; display: flex; justify-content: space-around; padding: 10px;"
                        imageContainer.appendChild(imageElem)
                        contents.appendChild(imageContainer)
                    }
                    if (!!chatname) createSection(contents, "User", chatname)
                    if (!!chatopponent) createSection(contents, "Characters", chatopponent.split("||$||"))
                    createSection(contents, "Memory", memory)
                    createSection(contents, "Temporary memory", tempmemory)
                    createSection(contents, "First message", prompt)
                    createSection(contents, "World info", worldinfo?.map(entry => wiEntryToString(entry)))
                } catch (e) {
                    console.error(e)
                }
                let favoriteLabel = isCharacterFavorite(name) ? "Unfavorite" : "Favorite"
                popupUtils.reset().title("Scenario Options").content(contents).css("min-height", "50%").css("min-width", "50%")
                    .button("Back", () => showCharacterList(undefined, false, true))
                    .button("Load scenario", async () => {
                        popupUtils.reset()
                        await loadLibraryEntryByName(name, "scenario", (payload) => {
                            kai_scenario_load(payload)
                        })
                    })
                    .button("Download scenario", async () => {
                        popupUtils.reset()
                        let data = await getDownloadDataFromManager(name)
                        if (data !== null) {
                            let { fileName, b64Url } = data
                            downloadB64URL(fileName, b64Url)
                        }
                    })
                    .button(favoriteLabel, async () => {
                        popupUtils.reset()
                        await toggleCharacterFavorite(name)
                        showCharacterList(undefined, false, true)
                    })
                    .button("Delete scenario", async () => {
                        popupUtils.reset()
                        msgboxYesNo("Are you sure you wish to delete? This will remove the server data if it is stored there as well.", "Library", async () => {
                            let deleted = await deleteLibraryEntryByMeta(charMeta, "scenario")
                            if (deleted) {
                                showCharacterList(undefined, false, true)
                            }
                        })
                    })
                    .button("Close", () => popupUtils.reset()).show()
            }
            scenariosContainer.appendChild(icon)
        }

        let customScenarios = allCharacterNames.filter(data => data?.type === "Scenario" && !!data?.favorite)
        // Favorite custom (user-defined) scenarios stored in the Library
        for (let i = 0; i < customScenarios.length; i++) {
            let charMeta = customScenarios[i]
            if (charMeta.type !== "Scenario") continue
            addCustomScenarioTile(charMeta);
        }

        // scenarios[0..scenario_sources.length-1] are from local scenario_sources files
        for (let i = 0; i < scenario_sources.length && i < scenarios.length; i++) {
            let scenario = scenarios[i]
            if (!scenario) continue
            let icon = createIcon(scenario.name, undefined)
            icon.addEventListener("click", scenario.handler)
            scenariosContainer.appendChild(icon)
        }

        // scenarios[scenario_sources.length..] are from scenario_db (built-in + server)
        for (let i = scenario_sources.length; i < scenarios.length; i++) {
            let scenario = scenarios[i]
            if (!scenario) continue
            if (scenario_db[i - scenario_sources.length]?.serverSaveTypeName === "Autosave") {
                continue
            }
            let image = undefined
            if (scenario?.thumbnail !== undefined) {
                image = `url('${scenario.thumbnail}')`
            }
            let icon = createIcon(scenario.name, image)
            icon.addEventListener("click", scenario.handler)
            scenariosContainer.appendChild(icon);
        }

        customScenarios = allCharacterNames.filter(data => data?.type === "Scenario" && !data?.favorite)
        // Custom (user-defined) scenarios stored in the Library
        for (let i = 0; i < customScenarios.length; i++) {
            let charMeta = customScenarios[i]
            if (charMeta.type !== "Scenario") continue
            addCustomScenarioTile(charMeta);
        }
    }

    // Load a section's content if it has not been built yet
    let loadSectionIfNeeded = async (label) => {
        if (loadedSections.has(label)) return
        loadedSections.add(label)
        if (label === "Autosaves")       { await buildAutosaveTiles() }
        else if (label === "Scenarios")  { await buildScenariosTiles() }
        else if (label === "Characters") {
            let state = initializeSectionPaginationState("Character", "")
            state.loadedCount = buildSectionContent("Character", 0, LIBRARY_PAGINATION_CHUNK_SIZE, false, state.sourceItems)
        }
        else if (label === "World Info") {
            let state = initializeSectionPaginationState("World Info", "")
            state.loadedCount = buildSectionContent("World Info", 0, LIBRARY_PAGINATION_CHUNK_SIZE, false, state.sourceItems)
        }
        else if (label === "Saves") {
            let state = initializeSectionPaginationState("Save", "")
            state.loadedCount = buildSectionContent("Save", 0, LIBRARY_PAGINATION_CHUNK_SIZE, false, state.sourceItems)
        }
        else if (label === "Documents") {
            let state = initializeSectionPaginationState("Document", "")
            state.loadedCount = buildSectionContent("Document", 0, LIBRARY_PAGINATION_CHUNK_SIZE, false, state.sourceItems)
        }
    }
    // Build the Bulk container (tiles instead of buttons)
    let bulkContainer = document.createElement("div")
    bulkContainer.classList.add("autoGrid", "library_bulk")
    bulkContainer.style.overflowX = "hidden"
    bulkContainer.style.marginBottom = "10px"
    bulkContainer.title = TYPE_TOOLTIPS["Bulk"]

    let bulkHeader = createIcon("Bulk operations", "url('/static/img/folder.svg')")
    bulkHeader.classList.add("searchExclude")
    bulkContainer.appendChild(bulkHeader)

    let addBulkTile = (name, image, tooltip, handler) => {
        let tile = createIcon(name, image)
        tile.title = tooltip
        tile.addEventListener("click", handler)
        bulkContainer.appendChild(tile)
    }

    addBulkTile("Migrate old data", "url('/static/img/upload.svg')", "Migrate data from legacy save slots to the Library", async () => {
        popupUtils.reset()
        waitingToast.setText(`Migrating old data`)
        waitingToast.show()
        try {
            await migrateOldData()
            waitingToast.setText(`Migration complete`)
            setTimeout(() => { waitingToast.hide() }, 3000)
        }
        catch (e) {
            waitingToast.hide()
            handleError(`Could not migrate old data: ${e}`)
        }
    })
    addBulkTile("Delete all", "url('/static/img/bin.svg')", "Delete all local library data (cannot be undone)", async () => {
        popupUtils.reset()
        msgboxYesNo("Are you sure you wish to delete all local data?", "Library", async () => {
            libraryChangesOccurred = true
            waitingToast.setText(`Deleting all local data`)
            waitingToast.show()
            let thumbnailManifest = await loadThumbnailManifestFromIndexDB()
            await Promise.all((thumbnailManifest.blockOrder || []).map(blockId => indexeddb_save(getThumbnailBlockIndexDBKey(blockId))))
            clearThumbnailRemoteAccessContext()
            await saveThumbnailManifestToIndexDB(createDefaultThumbnailManifest())
            await Promise.all(allCharacterNames.map(elem => indexeddb_save(`character_${elem.id || normalizeLibraryStorageName(elem.name)}`)))
            allCharacterNames = []
            await updateCharacterListFromAll()
            waitingToast.hide()
        })
    })
    addBulkTile("Download all", "url('/static/img/download.svg')", "Download all library data as a zip archive", async () => {
        popupUtils.reset()
        msgboxYesNo("Are you sure you wish to download all data?", "Library", async () => {
            waitingToast.setText(`Downloading all data`)
            waitingToast.show()
            await downloadZipExport()
            waitingToast.hide()
        })
    })
    addBulkTile("Upload all", "url('/static/img/upload.svg')", "Upload all library data from a zip archive", async () => {
        popupUtils.reset()
        msgboxYesNo("Are you sure you wish to upload all data from a zip archive?", "Library", async () => {
            libraryChangesOccurred = true
            waitingToast.setText(`Uploading all data from archive`)
            waitingToast.show()
            await uploadZipImport()
            await updateCharacterListFromAll()
            waitingToast.hide()
        })
    })

    // Build the Server options container (tiles instead of buttons)
    let serverContainer = document.createElement("div")
    serverContainer.classList.add("autoGrid", "library_server")
    serverContainer.style.overflowX = "hidden"
    serverContainer.style.marginBottom = "10px"
    serverContainer.title = TYPE_TOOLTIPS["Server options"]

    let serverHeader = createIcon("Server options", "url('/static/img/folder.svg')")
    serverHeader.classList.add("searchExclude")
    serverContainer.appendChild(serverHeader)

    let controlTile = createIcon("Control", "url('/static/img/folder.svg')")
    controlTile.title = "Configure the remote KCPP server data store settings"
    controlTile.addEventListener("click", () => controlRemoteDataStore())
    serverContainer.appendChild(controlTile)

    if (is_using_kcpp_with_server_saving()) {
        let syncTile = createIcon("Sync", "url('/static/img/sync.svg')")
        syncTile.title = "Sync all library data to the server now"
        syncTile.addEventListener("click", () => putAllCharacterManagerData())
        serverContainer.appendChild(syncTile)
    }

    let pruneTile = createIcon("Repair thumbnails", "url('/static/img/bin.svg')")
    pruneTile.title = "Repair thumbnail block stores (can be slow)"
    pruneTile.addEventListener("click", () => pruneLibraryThumbnailStores())
    serverContainer.appendChild(pruneTile)

    // Build the dropdown type selector toolbar
    let toolbarRow = document.createElement("div")
    toolbarRow.classList.add("settinglabel", "library_toolbar_row")
    toolbarRow.style.marginBottom = "10px"
    toolbarRow.style.display = "flex"
    toolbarRow.style.gap = "10px"
    toolbarRow.style.flexWrap = "wrap"
    toolbarRow.style.alignItems = "center"

    let typeSelect = document.createElement("select")
    typeSelect.classList.add("settinglabel")
    typeSelect.style.flexGrow = "0"
    typeSelect.style.minWidth = "150px"
    typeSelect.style.fontSize = "var(--main_font_size)"
    typeSelect.style.height = "100%"

    const DROPDOWN_OPTIONS = [
        { label: "Saves", containerClass: "Save", tooltip: TYPE_TOOLTIPS["Save"] },
        { label: "Scenarios",     containerClass: "Scenarios",  tooltip: TYPE_TOOLTIPS["Scenarios"] },
        { label: "Characters",    containerClass: "Character",   tooltip: TYPE_TOOLTIPS["Character"] },
        { label: "World Info",    containerClass: "World_Info",  tooltip: TYPE_TOOLTIPS["World Info"] },
        { label: "Documents",     containerClass: "Document",    tooltip: TYPE_TOOLTIPS["Document"] },
        { label: "Autosaves",     containerClass: "Autosave",    tooltip: TYPE_TOOLTIPS["Autosave"] },
        { label: "All",           containerClass: null,          tooltip: TYPE_TOOLTIPS["All"] },
        { label: "Bulk",          containerClass: "_bulk",       tooltip: TYPE_TOOLTIPS["Bulk"] },
        { label: "Server options",containerClass: "_server",     tooltip: TYPE_TOOLTIPS["Server options"] },
    ]

    const LIBRARY_SECTION_KEY = "esobold_library_section"
    let savedSection = localStorage.getItem(LIBRARY_SECTION_KEY)
    let initialSection = DROPDOWN_OPTIONS.some(o => o.label === savedSection) ? savedSection : DROPDOWN_OPTIONS[0].label
    if (isQuickStartSelectionMode && !!activeQuickStartSelectionContext?.initialSection) {
        initialSection = activeQuickStartSelectionContext.initialSection
    }

    for (let opt of DROPDOWN_OPTIONS) {
        let optElem = document.createElement("option")
        optElem.value = opt.label
        optElem.textContent = opt.label
        optElem.title = opt.tooltip
        if (opt.label === initialSection) {
            optElem.selected = true
        }
        typeSelect.appendChild(optElem)
    }
    toolbarRow.appendChild(typeSelect)

    if (isQuickStartSelectionMode) {
        let selectionHint = document.createElement("span")
        selectionHint.classList.add("settinglabel")
        selectionHint.style.flexGrow = "1"
        selectionHint.style.minWidth = "240px"
        selectionHint.innerText = `Quick Start: click tiles to select/deselect ${activeQuickStartSelectionContext?.itemType}`
        toolbarRow.appendChild(selectionHint)
    }

    // Search input (hidden for Bulk / Server options views)
    let searchInput = document.createElement("input")
    searchInput.classList.add("settinglabel", "fullScreenTextEditExclude")
    searchInput.title = "Search library items by name"
    searchInput.placeholder = "Search"
    searchInput.type = "text"
    searchInput.style.flexGrow = "1"
    searchInput.style.minWidth = "100px"
    searchInput.addEventListener("change", () => searchData(searchInput.value.toLowerCase()))
    searchInput.addEventListener("input", () => searchData(searchInput.value.toLowerCase()))
    toolbarRow.appendChild(searchInput)

    // updateView lazily loads section content on first view, then shows/hides containers
    let updateView = async (selectedType) => {
        let isBulk   = selectedType === "Bulk"
        let isServer = selectedType === "Server options"
        let isAll    = selectedType === "All"

        // Load content for the section(s) being shown, if not already built
        if (isAll) {
            await Promise.all(
                DROPDOWN_OPTIONS
                    .filter(o => !["All", "Bulk", "Server options"].includes(o.label))
                    .map(o => loadSectionIfNeeded(o.label))
            )
        } else if (!isBulk && !isServer) {
            await loadSectionIfNeeded(selectedType)
        }

        let opt = DROPDOWN_OPTIONS.find(o => o.label === selectedType)

        containers.forEach(container => {
            let show = false
            if (isAll) {
                show = true
            } else if (!isBulk && !isServer && opt) {
                show = container.classList.contains(opt.containerClass)
            }
            container.style.display = show ? "grid" : "none"
            container.dataset.hidden = show ? "false" : "true"
        })

        bulkContainer.style.display   = isBulk   ? "grid" : "none"
        bulkContainer.dataset.hidden   = isBulk   ? "false" : "true"
        serverContainer.style.display = isServer  ? "grid" : "none"
        serverContainer.dataset.hidden = isServer  ? "false" : "true"

        // Hide search input for Bulk / Server options
        searchInput.style.display = (isBulk || isServer) ? "none" : ""

        // Clear search when switching views
        if (searchInput.value) {
            searchInput.value = ""
            searchData("")
        }

        maybeLoadNextSectionPages()
    }

    typeSelect.addEventListener("change", () => {
        if (!isQuickStartSelectionMode) {
            localStorage.setItem(LIBRARY_SECTION_KEY, typeSelect.value)
        }
        updateView(typeSelect.value)
    })

    // Assemble the popup
    popupUtils.reset().title(`Library (${allCharacterNames.length})`).css("height", "80%").css("width", "80%")
    popupUtils.content(toolbarRow)
    containers.forEach(container => popupUtils.content(container))
    popupUtils.content(bulkContainer)
    popupUtils.content(serverContainer)

    // Close button — close popup first, then prompt to sync if changes occurred
    let buttonGroup = popupUtils.resetButtonGroup()
    if (isQuickStartSelectionMode) {
        buttonGroup.button("Back to Quick Start", () => {
            popupUtils.reset()
            window.quickStartLibrarySelectionContext = null
            showQuickStartPopup()
        })
    } else {
        buttonGroup.button("Close", () => {
            popupUtils.reset()
            window.quickStartLibrarySelectionContext = null
            if (libraryChangesOccurred && is_using_kcpp_with_server_saving()) {
                msgboxYesNo("Changes were made to the library. Would you like to sync to the server now?", "Library",
                    () => { putAllCharacterManagerData() },
                    null)
            }
        })
    }
    buttonGroup.show()

    // Apply initial view (from localStorage if available, otherwise first option)
    updateView(initialSection)

    popupUtils.contentElem.addEventListener("scroll", () => {
        maybeLoadNextSectionPages()
    }, false)

    // Attach drop zone to the entire popup content area (active for all views except Bulk / Server options)
    let dropZoneActive = () => typeSelect.value !== "Bulk" && typeSelect.value !== "Server options"

    popupUtils.contentElem.addEventListener("dragover", (e) => {
        if (dropZoneActive()) {
            e.preventDefault()
            e.stopPropagation()
        }
    }, false)

    popupUtils.contentElem.addEventListener("drop", (e) => {
        if (!dropZoneActive()) return
        let files = e.dataTransfer.files
        if (files && files.length > 0) {
            e.preventDefault()
            e.stopPropagation()
            let validFiles = [...files].filter(file => file != null && file.name && file.name !== "" && file.type)
            if (validFiles.length > 0) {
                popupUtils.reset()
                libraryChangesOccurred = true
                window.pending_library_upload = true
                fileInputToFilesExtensionAware(validFiles, async (result, progress) => {
                    let waitingText = `Saving library item ${result.fileName} (${progress.currentIndex + 1}/${progress.totalCount})`
                    await managerUploadHandler(result, waitingText)
                }, {
                    concurrencyLimit: LIBRARY_UPLOAD_CONCURRENCY_LIMIT,
                }).finally(() => {
                    window.pending_library_upload = false
                    waitForLibraryAndShow()
                })
            }
            else {
                handleError("No valid files selected")
            }
        }
    }, false)

    // Fix colour of bottom border for popup
    popupUtils.buttonsElem.style["paddingBottom"] = "0px"
}

// Native character creator popup for esobold
function showCharacterCreator() {
    const form = document.createElement('div');
    form.classList.add("characterCreatorGrid")

    const makeLabel = (text) => {
        const l = document.createElement('label');
        l.innerText = text;
        return l;
    };
    const makeInput = (type = 'text') => {
        const i = document.createElement('input');
        i.type = type;
        i.classList.add('textbox');
        return i;
    };
    const makeArea = () => {
        const a = document.createElement('textarea');
        a.classList.add('textbox');
        a.rows = 4;
        return a;
    };
    const addOption = (select, value, text) => {
        const o = document.createElement('option');
        o.value = value;
        o.text = text;
        select.appendChild(o);
    };

    const nameInp = makeInput();
    const creatorInp = makeInput();
    const versionInp = makeInput();
    versionInp.placeholder = '1.0';
    const tagsInp = makeInput();
    tagsInp.placeholder = 'comma,separated,tags';
    const personalityArea = makeArea();
    const descriptionArea = makeArea();
    const mesExampleArea = makeArea();
    const firstMesArea = makeArea();
    firstMesArea.rows = 3;
    const altGreetingsArea = makeArea();
    altGreetingsArea.placeholder = 'One greeting per line';
    const creatorNotesArea = makeArea();
    const systemPromptArea = makeArea();
    const postHistoryArea = makeArea();

    // World Info group selector
    const wiGroupSelect = document.createElement('select');
    wiGroupSelect.classList.add('textbox');
    const wiCustomGroup = makeInput();
    wiCustomGroup.placeholder = 'Or enter custom WI group (optional)';
    addOption(wiGroupSelect, '', '— No WI group —');
    try {
        const potentialWIGroups = (current_wi || []).map(w => {
            return (w?.wigroup || '').trim()
        }).filter(x => x.length > 0);
        const distinctWIGroups = [...new Set(potentialWIGroups)].sort();
        distinctWIGroups.forEach(g => addOption(wiGroupSelect, g, g));
    }
    catch (e) {
        handleError(e)
    }

    // Image upload and preview
    let imageFile = null, imagePreview = document.createElement('img');
    imagePreview.style.maxHeight = '120px';
    imagePreview.style.borderRadius = '8px';
    imagePreview.style.display = 'none';
    const imageInp = makeInput('file');
    imageInp.accept = 'image/png';
    imageInp.onchange = () => {
        const f = imageInp.files?.[0];
        if (!f) {
            return;
        }
        imageFile = f;
        try {
            const url = URL.createObjectURL(f);
            imagePreview.src = url;
            imagePreview.style.display = '';
            // best-effort revoke after load
            imagePreview.onload = () => {
                try {
                    URL.revokeObjectURL(url);
                }
                catch (e) {
                    handleError(e)
                }
            };
        }
        catch (e) {
            handleError(e)
        }
    };

    // Layout: two columns
    const col = () => {
        const d = document.createElement('div');
        d.style.display = 'flex';
        d.style.flexDirection = 'column';
        d.style.gap = '8px';
        return d;
    };
    const leftCol = col();
    const rightCol = col();
    const add = (container, label, control, extra = null) => {
        container.append(label, control);
        if (extra) {
            container.append(extra);
        }
    };

    // Left (primary)
    add(leftCol, makeLabel('Name'), nameInp);
    add(leftCol, makeLabel('Creator'), creatorInp);
    add(leftCol, makeLabel('Version'), versionInp);
    add(leftCol, makeLabel('Tags'), tagsInp);
    add(leftCol, makeLabel('Personality'), personalityArea);
    add(leftCol, makeLabel('Memory / Description'), descriptionArea);
    add(leftCol, makeLabel('First message'), firstMesArea);

    // Right (secondary)
    add(rightCol, makeLabel('Example dialogue'), mesExampleArea);
    add(rightCol, makeLabel('Alternate greetings (one per line)'), altGreetingsArea);
    add(rightCol, makeLabel('Creator notes'), creatorNotesArea);
    add(rightCol, makeLabel('System prompt'), systemPromptArea);
    add(rightCol, makeLabel('Post history instructions'), postHistoryArea);
    add(rightCol, makeLabel('World Info group'), wiGroupSelect, wiCustomGroup);
    add(rightCol, makeLabel('Avatar image'), imageInp, imagePreview);

    form.append(leftCol, rightCol);

    const doSave = async () => {
        const name = (nameInp.value || '').trim();
        if (!name) {
            alert('Character must have a name.');
            return;
        }
        if (!imageFile) {
            alert('Please choose an avatar image.');
            return;
        }

        // Confirm overwrite if needed
        const exists = (allCharacterNames || []).some(c => c?.name === name);
        if (exists && !confirm(`Character "${name}" exists. Overwrite?`)) {
            return;
        }

        // Build Tavern v2-compatible inner data object (esobold stores inner fields)
        const tags = (tagsInp.value || '')
            .split(',')
            .map(s => s.trim())
            .filter(s => s.length > 0);
        const altGreetings = (altGreetingsArea.value || '')
            .split(/\r?\n/)
            .map(s => s.trim())
            .filter(s => s.length > 0);

        const selectedGroup = (wiCustomGroup.value || '').trim() || wiGroupSelect.value;
        let character_book = null;
        if (selectedGroup) {
            try {
                const entries = (current_wi || []).filter(e => (e?.wigroup || '') === selectedGroup);
                let id = 0, convertedEntries = entries.map(entry => {
                    let convertedEntry = Object.assign(entry, {
                        keys: entry?.key?.split(",").filter(k => k !== "") || [],
                        secondary_keys: entry?.keysecondary?.split(",").filter(k => k !== "") || [],
                        uid: id++
                    });
                    delete convertedEntry?.key;
                    delete convertedEntry?.keysecondary;
                    delete convertedEntry?.wigroup;
                    return convertedEntry;
                })
                character_book = { name: selectedGroup, entries: convertedEntries };
            }
            catch (e) {
                handleError(e)
            }
        }

        const charInner = {
            name,
            description: descriptionArea.value || '',
            personality: personalityArea.value || '',
            mes_example: mesExampleArea.value || '',
            first_mes: firstMesArea.value || '',
            creator: creatorInp.value || '',
            creator_notes: creatorNotesArea.value || '',
            system_prompt: systemPromptArea.value || '',
            post_history_instructions: postHistoryArea.value || '',
            alternate_greetings: altGreetings,
            character_book,
            tags,
            character_version: (versionInp.value || '1.0')
        };

        try {
            waitingToast.setText(`Saving character ${name}`);
            waitingToast.show();

            // Thumbnail and full image
            const thumbUrl = await generateThumbnail(imageFile, [256, 256]);

            const pngBytes = await new Promise((resolve, reject) => {
                const fr = new FileReader(), fileByteArray = [];
                fr.onerror = reject;
                fr.onloadend = (e) => {
                    if (e.target.readyState == FileReader.DONE) {
                        resolve(new Uint8Array(e.target.result))
                    }
                    reject()
                }
                fr.readAsArrayBuffer(imageFile);
            });

            const pngOut = tavernTool.embedIntoPng(pngBytes, charInner);
            var text = '';
            // Stack size limits apply, so does it in bulk but within reason
            for (var i = 0; i < Math.ceil(pngOut.length / 32768.0); i++) {
                text += String.fromCharCode.apply(null, pngOut.slice(i * 32768, Math.min((i + 1) * 32768, pngOut.length)))
            }
            let dataUrl = `data:image/png;base64,${btoa(text)}`

            let resolvedName = normalizeLibraryStorageName(name, "No character name")
            let existingMeta = getLibraryMetaForName(resolvedName)
            if (!!existingMeta && !localsettings?.overwriteCharacterOnNameCollision && typeof getNextAutoincrementName === "function") {
                resolvedName = getNextAutoincrementName(resolvedName)
                existingMeta = undefined
            }
            let resolvedId = existingMeta?.id || resolvedName

            charInner.name = normalizeLibraryStorageName(name, "No character name")
            const toSave = { id: resolvedId, name: resolvedName, data: charInner, image: String(dataUrl) };
            await indexeddb_save(`character_${resolvedId}`, JSON.stringify(toSave));

            let thumbnailHash = await registerThumbnailDataUrl(thumbUrl)

            // Update list
            allCharacterNames = (allCharacterNames || []).filter(c => `${c?.id || ""}` !== `${resolvedId}`);
            allCharacterNames.push({ id: resolvedId, name: resolvedName, thumbnailHash, type: 'Character', favorite: !!existingMeta?.favorite });
            await updateCharacterListFromAll();

            waitingToast.hide();
            popupUtils.reset();
            libraryChangesOccurred = true;
            showCharacterList(undefined, false, true);
        }
        catch (e) {
            handleError(e);
            waitingToast.hide();
        }
    };

    popupUtils.reset()
        .title('New Character')
        .content(form)
        .button('Save', doSave)
        .button('Close', () => popupUtils.reset())
        .show();
}

// Backwards-compat for existing button in scenarios
function character_creator() {
    try {
        hide_popups();
        showCharacterCreator();
    }
    catch (e) {
        handleError(e);
    }
}

window.extractExampleMessages = (messagesText) => {
    return messagesText.split("<START>").filter(c => !!c).map(c => c.trim())
}

window.formatExampleMessages = (messageText) => {
    if (!!messageText)
    {
        return extractExampleMessages(messageText).map(c => `Example messages:\n\n${c}`).join("\n\n")
    }
    return "";
}