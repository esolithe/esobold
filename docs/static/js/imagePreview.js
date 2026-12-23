window.addEventListener("load", () => {
  interactByDuration(document.body, async (duration, elem) => {
    if (duration > 500) {
      let isImageElem = elem.nodeName === "IMG"
      let isDivWithImageElem = elem.nodeName === "DIV" && elem.classList.contains("containAndScaleImage") && elem.closest("#chat_msg_body") !== null && elem.style?.backgroundImage.startsWith("var(--img_character_")
      if (!isImageElem && !isDivWithImageElem)
      {
        return
      }
      let isThumbnailElem = (elem.style?.backgroundImage || "").startsWith("var(--img_character")
      let imgContent;
      if (isThumbnailElem) {
        let varName = elem.style.backgroundImage.replace(/^var\((.*)\)$/, "$1")
        let chatNameOrIds = Object.entries(charThumbnailLinks).map(entry => {
          let [key, value] = entry
          if (value === varName) {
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