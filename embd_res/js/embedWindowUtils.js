// TODO Unify with the filesystem embed popups
let getEmbedRegistry = () => {
  if (!window.kcppFsEmbeds) {
    window.kcppFsEmbeds = {}
  }
  return window.kcppFsEmbeds
}

let clampEmbedLayout = (layout = {}) => {
  let viewportWidth = Math.max(1, window.innerWidth || 1)
  let viewportHeight = Math.max(1, window.innerHeight || 1)
  let minWidth = Math.min(180, viewportWidth)
  let minHeight = Math.min(140, viewportHeight)
  let width = Math.max(minWidth, Math.min(parseInt(layout.width ?? Math.floor(viewportWidth * 0.4)) || minWidth, viewportWidth))
  let height = Math.max(minHeight, Math.min(parseInt(layout.height ?? Math.floor(viewportHeight * 0.4)) || minHeight, viewportHeight))
  let x = Math.max(0, Math.min(parseInt(layout.x ?? 0) || 0, Math.max(0, viewportWidth - width)))
  let y = Math.max(0, Math.min(parseInt(layout.y ?? 0) || 0, Math.max(0, viewportHeight - height)))
  return {
    x,
    y,
    width,
    height,
    viewportWidth,
    viewportHeight
  }
}

let raiseEmbed = (container) => {
  window.kcppFsEmbedZ = (window.kcppFsEmbedZ || 4000) + 1
  container.style.zIndex = `${window.kcppFsEmbedZ}`
}

let closeEmbedByName = (name) => {
  let registry = getEmbedRegistry()
  let normalizedName = `${name || ""}`.trim()
  if (normalizedName === "") {
    return {
      success: false,
      closed: false,
      reason: "Missing embed name."
    }
  }
  let existing = registry[normalizedName]
  if (!!existing?.container) {
    existing.container.remove()
  }
  delete registry[normalizedName]
  return {
    success: true,
    closed: !!existing,
    name: normalizedName
  }
}

let createEmbedContentElement = (kind, content) => {
  let embedElem;
  if (kind === "image") {
    embedElem = document.createElement("img")
    embedElem.className = "kcpp-fs-embed-content kcpp-fs-embed-media"
    embedElem.loading = "lazy"
    embedElem.decoding = "async"
  } else if (kind === "video") {
    embedElem = document.createElement("video")
    embedElem.className = "kcpp-fs-embed-content kcpp-fs-embed-media"
    embedElem.controls = true
  } else if (kind === "audio") {
    embedElem = document.createElement("audio")
    embedElem.className = "kcpp-fs-embed-content kcpp-fs-embed-audio"
    embedElem.controls = true
  } else if (kind === "html") {
    embedElem = document.createElement("iframe")
    embedElem.className = "kcpp-fs-embed-content kcpp-fs-embed-iframe"
    embedElem.frameBorder = "0"
  } else {
    embedElem = document.createElement("embed")
    embedElem.className = "kcpp-fs-embed-content"
    embedElem.type = "text/html"
  }
  embedElem.src = content
  return embedElem
}

window.openEmbedWindow = async (args = {}) => {
  let normalizedName = `${args?.name || ""}`.trim()
  let content = (args?.content || "").trim();
  let targetKind = args?.type
  if (normalizedName === "") {
    throw new Error("Missing embed name.")
  }
  if (content === "" && !args?.contentElementCreator) {
    throw new Error("Missing embed content.")
  }
  let layout = clampEmbedLayout(args)
  let registry = getEmbedRegistry()
  let existing = registry[normalizedName]
  let container = existing?.container
  let titleElem = existing?.titleElem
  let contentElem = existing?.contentElem
  let contentKind = existing?.contentKind || "embed"

  let customContentCreation = args?.contentElementCreator || createEmbedContentElement
  if (!container) {
    container = document.createElement("div")
    container.className = "kcpp-fs-embed-window"
    container.onmousedown = () => raiseEmbed(container)

    titleElem = document.createElement("div")
    titleElem.className = "kcpp-fs-embed-title"

    let header = document.createElement("div")
    header.className = "kcpp-fs-embed-header"
    header.addEventListener("mousedown", (e) => {
      if (e.target.closest("button")) return
      e.preventDefault()
      raiseEmbed(container)
      let startX = e.clientX - container.offsetLeft
      let startY = e.clientY - container.offsetTop
      let onMouseMove = (me) => {
        let newX = Math.max(0, Math.min(me.clientX - startX, window.innerWidth - container.offsetWidth))
        let newY = Math.max(0, Math.min(me.clientY - startY, window.innerHeight - container.offsetHeight))
        container.style.left = `${newX}px`
        container.style.top = `${newY}px`
      }
      let onMouseUp = () => {
        document.removeEventListener("mousemove", onMouseMove)
        document.removeEventListener("mouseup", onMouseUp)
      }
      document.addEventListener("mousemove", onMouseMove)
      document.addEventListener("mouseup", onMouseUp)
    })

    let expandBtn = document.createElement("button")
    expandBtn.type = "button"
    expandBtn.className = "kcpp-fs-embed-button"
    expandBtn.innerText = "↗"
    expandBtn.title = "Open in new tab"
    if (!!args?.expandCallback) {

      expandBtn.onclick = args.expandCallback
    }

    let closeBtn = document.createElement("button")
    closeBtn.type = "button"
    closeBtn.className = "kcpp-fs-embed-button"
    closeBtn.innerText = "✕"
    closeBtn.title = "Close"
    closeBtn.onclick = () => closeEmbedByName(normalizedName)

    contentElem = customContentCreation(targetKind, content)
    contentKind = targetKind

    header.appendChild(titleElem)
    header.appendChild(expandBtn)
    header.appendChild(closeBtn)
    container.appendChild(header)
    container.appendChild(contentElem)
    document.body.appendChild(container)

    registry[normalizedName] = {
      container,
      titleElem,
      contentElem,
      contentKind
    }
  }

  if (contentKind !== targetKind || !!args?.contentElementCreator) {
    let nextContentElem = customContentCreation(targetKind, content)
    if (!!contentElem?.parentElement) {
      contentElem.parentElement.replaceChild(nextContentElem, contentElem)
    }
    contentElem = nextContentElem
    contentKind = targetKind
    registry[normalizedName] = {
      container,
      titleElem,
      contentElem,
      contentKind
    }
  }

  titleElem.innerText = `${normalizedName}`
  container.style.left = `${layout.x}px`
  container.style.top = `${layout.y}px`
  container.style.width = `${layout.width}px`
  container.style.height = `${layout.height}px`
  container.dataset.embedName = normalizedName
  raiseEmbed(container)

  return {
    success: true,
    name: normalizedName,
    content: content,
    ...layout,
  }
}