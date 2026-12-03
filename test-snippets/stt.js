let stt = new SpeechRecognition()
stt.continuous = true
stt.interimResults = true
stt.maxAlternatives = 10
// stt.processLocally = true
stt.lang = 'zh-CN'
/* @type {HTMLVideoElement!} */
let v = document.querySelector('video')
let stream = v.captureStream()
let track = stream.getTracks().find((t) => t.kind == 'audio')

stt.onstart = (e) => {
  console.log('onstart', e)
}
stt.onend = (e) => {
  console.log('onend', e)
}
stt.onresult = (e) => {
  let interim_transcript = ''
  console.log('onresult', e)

  for (var i = e.resultIndex; i < e.results.length; ++i) {
    if (e.results[i].isFinal) {
      //   final_transcript += e.results[i][0].transcript;
      console.log('final', e.results[i][0].transcript)
    } else {
      interim_transcript += e.results[i][0].transcript
    }
  }
  console.log('interim', interim_transcript)
}
stt.onerror = (e) => {
  console.log('onerror', e)
}

setTimeout(() => {
  stt.start(track)
}, 1000)
