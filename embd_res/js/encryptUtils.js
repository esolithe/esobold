const ENCRYPTION_V2_VERSION = 2
const ENCRYPTION_V2_ALGORITHM = "AES-GCM"
const ENCRYPTION_V2_KDF = "PBKDF2-SHA-256"
const ENCRYPTION_V2_KDF_ITERATIONS = 600000 // Recommended standard
const ENCRYPTION_V2_KEY_BYTES = 32
const ENCRYPTION_V2_SALT_BYTES = 16
const ENCRYPTION_V2_IV_BYTES = 12

let pendingEncryptCount = 0

let beginEncryptOperation = (operationLabel) => {
	pendingEncryptCount += 1
	window["pending_encrypt"] = true
	waitingToast.setText(operationLabel)
	waitingToast.show()
}

let resolveEncryptOperationLabel = (labelLike, fallbackLabel) => {
	let label = `${labelLike || ""}`.trim()
	return label === "" ? fallbackLabel : label
}

let endEncryptOperation = () => {
	pendingEncryptCount = Math.max(0, pendingEncryptCount - 1)
	window["pending_encrypt"] = pendingEncryptCount > 0
	if (pendingEncryptCount === 0) {
		waitingToast.hide()
	}
}

let canUseWebCryptoEncryption = () => {
	return window?.isSecureContext === true && !!window?.crypto?.subtle && typeof TextEncoder !== "undefined" && typeof TextDecoder !== "undefined"
}

let bytesToBase64 = (bytes) => {
	let chunkSize = 0x8000 // 32KB
	let binary = ""
	for (let i = 0; i < bytes.length; i += chunkSize) {
		let chunk = bytes.subarray(i, i + chunkSize)
		binary += String.fromCharCode(...chunk)
	}
	return btoa(binary)
}

let base64ToBytes = (base64Value) => {
	let binary = atob(base64Value)
	let bytes = new Uint8Array(binary.length)
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i)
	}
	return bytes
}

let parseEncryptionEnvelope = (rawData) => {
	if (rawData && typeof rawData === "object" && !Array.isArray(rawData)) {
		return rawData
	}
	let value = `${rawData || ""}`
	if (value.trim() === "") {
		throw new Error("Encrypted payload is empty")
	}

	let parsedData = undefined
	try {
		parsedData = JSON.parse(value)
	}
	catch (_e) {
		try {
			parsedData = JSON.parse(atob(value))
		}
		catch (_e2) {
			throw new Error("Encrypted payload is malformed")
		}
	}

	if (!parsedData || typeof parsedData !== "object" || Array.isArray(parsedData)) {
		throw new Error("Encrypted payload has invalid envelope")
	}
	return parsedData
}

let isV2Envelope = (envelope) => {
	return Number(envelope?.version) === ENCRYPTION_V2_VERSION &&
		`${envelope?.algorithm || ""}`.toUpperCase() === ENCRYPTION_V2_ALGORITHM &&
		typeof envelope?.salt === "string" &&
		typeof envelope?.iv === "string" &&
		typeof envelope?.ciphertext === "string"
}

let isLegacyEnvelope = (envelope) => {
	return typeof envelope?.salt === "string" && typeof envelope?.iv === "string" && typeof envelope?.text === "string"
}

let legacyEncrypt = (key, data) => {
	let iv = forge.random.getBytesSync(16)
	let salt = forge.random.getBytesSync(128)
	let saltedKey = forge.pkcs5.pbkdf2(key, salt, 10, 16)
	let utf8Encode = new TextEncoder()
	let someBytes = utf8Encode.encode(data)
	let cipher = forge.cipher.createCipher("AES-CBC", saltedKey)
	cipher.start({ iv: iv })
	cipher.update(forge.util.createBuffer(someBytes))
	cipher.finish()
	let encryptedObj = {
		salt: btoa(salt),
		iv: btoa(iv),
		text: cipher.output.toHex(),
	}
	return btoa(JSON.stringify(encryptedObj))
}

let legacyDecrypt = (key, envelope) => {
	let encryptedBytes = forge.util.hexToBytes(envelope.text)
	let saltedKey = forge.pkcs5.pbkdf2(key, atob(envelope.salt), 10, 16)
	let decipher = forge.cipher.createDecipher("AES-CBC", saltedKey)
	decipher.start({ iv: atob(envelope.iv) })
	let length = encryptedBytes.length
	let chunkSize = 1024 * 64
	let index = 0
	let decryptedChunks = []
	do {
		decryptedChunks.push(decipher.output.getBytes())
		let buf = forge.util.createBuffer(encryptedBytes.substr(index, chunkSize))
		decipher.update(buf)
		index += chunkSize
	} while (index < length)
	decipher.finish()
	decryptedChunks.push(decipher.output.getBytes())
	return decryptedChunks.join("")
}

let deriveWebCryptoKey = async (password, saltBytes, iterations) => {
	let keyMaterial = await window.crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(password),
		"PBKDF2",
		false,
		["deriveKey"]
	)
	return window.crypto.subtle.deriveKey(
		{
			name: "PBKDF2",
			salt: saltBytes,
			iterations,
			hash: "SHA-256"
		},
		keyMaterial,
		{ name: "AES-GCM", length: ENCRYPTION_V2_KEY_BYTES * 8 },
		false,
		["encrypt", "decrypt"]
	)
}

let webCryptoEncrypt = async (password, plaintext) => {
	let saltBytes = window.crypto.getRandomValues(new Uint8Array(ENCRYPTION_V2_SALT_BYTES))
	let ivBytes = window.crypto.getRandomValues(new Uint8Array(ENCRYPTION_V2_IV_BYTES))
	let key = await deriveWebCryptoKey(password, saltBytes, ENCRYPTION_V2_KDF_ITERATIONS)
	let encryptedBytes = await window.crypto.subtle.encrypt(
		{ name: "AES-GCM", iv: ivBytes },
		key,
		new TextEncoder().encode(plaintext)
	)

	let encryptedEnvelope = {
		version: ENCRYPTION_V2_VERSION,
		algorithm: ENCRYPTION_V2_ALGORITHM,
		kdf: ENCRYPTION_V2_KDF,
		iterations: ENCRYPTION_V2_KDF_ITERATIONS,
		salt: bytesToBase64(saltBytes),
		iv: bytesToBase64(ivBytes),
		ciphertext: bytesToBase64(new Uint8Array(encryptedBytes))
	}
	return btoa(JSON.stringify(encryptedEnvelope))
}

let webCryptoDecrypt = async (password, envelope) => {
	let saltBytes = base64ToBytes(envelope.salt)
	let ivBytes = base64ToBytes(envelope.iv)
	let encryptedBytes = base64ToBytes(envelope.ciphertext)
	let iterations = Number(envelope.iterations) > 0 ? Number(envelope.iterations) : ENCRYPTION_V2_KDF_ITERATIONS
	let key = await deriveWebCryptoKey(password, saltBytes, iterations)
	let decryptedBuffer = await window.crypto.subtle.decrypt(
		{ name: "AES-GCM", iv: ivBytes },
		key,
		encryptedBytes
	)
	return new TextDecoder().decode(decryptedBuffer)
}

window.encrypt = async (key, data, operationLabel = "Encrypting") => {
	beginEncryptOperation(resolveEncryptOperationLabel(operationLabel, "Encrypting"))

	try {
		let normalizedKey = `${key || ""}`
		let normalizedData = `${data || ""}`
		if (canUseWebCryptoEncryption()) {
			return await webCryptoEncrypt(normalizedKey, normalizedData)
		}
		return legacyEncrypt(normalizedKey, normalizedData)
	}
	finally {
		endEncryptOperation()
	}
}

window.decrypt = async (key, data, operationLabel = "Decrypting") => {
	beginEncryptOperation(resolveEncryptOperationLabel(operationLabel, "Decrypting"))

	try {
		let normalizedKey = `${key || ""}`
		let envelope = parseEncryptionEnvelope(data)
		if (isV2Envelope(envelope)) {
			if (!canUseWebCryptoEncryption()) {
				throw new Error("WebCrypto is unavailable in this browser context; cannot decrypt v2 payload")
			}
			return await webCryptoDecrypt(normalizedKey, envelope)
		}
		if (isLegacyEnvelope(envelope)) {
			return legacyDecrypt(normalizedKey, envelope)
		}
		throw new Error("Unsupported encrypted payload format")
	}
	finally {
		endEncryptOperation()
	}
}