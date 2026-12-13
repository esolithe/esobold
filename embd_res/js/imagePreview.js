window.addEventListener("load", () => {
  interactByDuration(document.body, async (duration, elem) => {
    if (elem.nodeName === "IMG" && duration > 500) {
      let isThumbnailElem = (elem.style?.backgroundImage || "").startsWith("var(--img_character")
      let imgContent;
      if (isThumbnailElem) {
        let styledName = elem.style.backgroundImage.replace(/^var\(--img_character_(.*)\)$/, "$1")
        let chatNameOrIds = Object.entries(charThumbnailLinks).map(entry => {
          let [key, value] = entry
          if (value === styledName) {
            return key
          }
          return null
        }).filter(c => c !== null)
        if (chatNameOrIds.length > 0) {
          imgContent = (await getCharacterData(chatNameOrIds[0])).image
        }
      } else if (elem?.src !== undefined) {
        imgContent = elem.src
      }

      if (!!imgContent) {
        await openEmbedWindow({
          name: "Image preview",
          content: imgContent,
          type: "image",
          contentElementCreator: (type, content) => {
            let embedElem = document.createElement("img")
            embedElem.className = "kcpp-fs-embed-content kcpp-fs-embed-media"
            embedElem.src = content
            return embedElem
          },
          expandCallback: () => {
            window.open(imgContent, "_blank")
          },
          x: 100, // Offset each new window to avoid exact overlap
          y: 100,
          width: 500,
          height: 500
        })
      }
    }
  })
})