"use strict";
const common_vendor = require("../../common/vendor.js");
const utils_request = require("../../utils/request.js");
const _sfc_main = {
  data() {
    return {
      cameraPosition: "back",
      isAuth: false,
      flashMode: "off",
      gridType: "none",
      activeTemplate: "",
      templateName: "",
      customSketchUrl: "",
      showTemplates: false,
      aiRunning: false,
      aiTimer: null,
      grokRunning: false,
      grokTimer: null,
      isAudioEnabled: false,
      isAnalyzing: false,
      isSpeaking: false,
      aiMessage: "",
      isLevelEnabled: false,
      tiltAngle: 0,
      smoothedAngle: 0,
      lastRawAngle: 0,
      isLeveled: false,
      isFlat: false,
      lastVibrateTime: 0,
      serverUrl: utils_request.getBaseUrl(),
      audioContext: null
    };
  },
  computed: {
    flashDesc() {
      const map = { "off": "关", "on": "开", "torch": "常亮" };
      return map[this.flashMode];
    }
  },
  onLoad() {
    this.initCamera();
    this.initAudioContext();
  },
  onShow() {
    if (this.isLevelEnabled) {
      this.startLevelSensor();
    }
  },
  onHide() {
    this.stopLevelSensor();
  },
  onUnload() {
    this.stopAI();
    this.stopGrok();
    this.stopLevelSensor();
  },
  methods: {
    toggleLevel() {
      this.isLevelEnabled = !this.isLevelEnabled;
      if (this.isLevelEnabled) {
        this.startLevelSensor();
      } else {
        this.stopLevelSensor();
        this.isLeveled = false;
        this.isFlat = false;
        this.tiltAngle = 0;
        this.smoothedAngle = 0;
        this.lastRawAngle = 0;
      }
    },
    startLevelSensor() {
      common_vendor.index.startAccelerometer({
        interval: "ui",
        success: () => {
          common_vendor.index.onAccelerometerChange((res) => {
            if (Math.abs(res.z) > 0.85) {
              this.isFlat = true;
              this.isLeveled = false;
              return;
            } else {
              this.isFlat = false;
            }
            let rawAngle = Math.atan2(res.x, -res.y) * (180 / Math.PI);
            let delta = rawAngle - this.lastRawAngle;
            if (delta > 180) {
              rawAngle -= 360;
            } else if (delta < -180) {
              rawAngle += 360;
            }
            this.lastRawAngle = rawAngle;
            this.smoothedAngle = this.smoothedAngle + (rawAngle - this.smoothedAngle) * 0.08;
            const targetAngle = Math.round(this.smoothedAngle / 90) * 90;
            const diff = Math.abs(this.smoothedAngle - targetAngle);
            if (diff < 3.5) {
              if (!this.isLeveled) {
                this.isLeveled = true;
                const now = Date.now();
                if (now - this.lastVibrateTime > 1e3) {
                  common_vendor.index.vibrateShort();
                  this.lastVibrateTime = now;
                }
              }
              this.tiltAngle = -targetAngle;
            } else {
              this.isLeveled = false;
              this.tiltAngle = -this.smoothedAngle;
            }
          });
        },
        fail: (err) => {
          common_vendor.index.__f__("log", "at pages/camera/index.vue:247", "传感器启动失败", err);
        }
      });
    },
    stopLevelSensor() {
      common_vendor.index.stopAccelerometer();
    },
    chooseAndUploadSketch() {
      common_vendor.index.chooseMedia({
        count: 1,
        mediaType: ["image"],
        sourceType: ["album"],
        success: (res) => {
          const filePath = res.tempFiles[0].tempFilePath;
          common_vendor.index.showLoading({ title: "生成线稿中..." });
          common_vendor.index.uploadFile({
            url: `${this.serverUrl}/generate-sketch`,
            filePath,
            name: "file",
            success: (uploadRes) => {
              common_vendor.index.hideLoading();
              if (uploadRes.statusCode === 200) {
                try {
                  const data = JSON.parse(uploadRes.data);
                  if (data.sketchUrl) {
                    this.customSketchUrl = data.sketchUrl;
                    this.activeTemplate = "";
                    this.templateName = "";
                    this.showTemplates = false;
                    common_vendor.index.showToast({ title: "线稿已加载", icon: "success" });
                  }
                } catch (e) {
                  common_vendor.index.showToast({ title: "解析失败", icon: "none" });
                }
              } else {
                common_vendor.index.showToast({ title: "生成失败", icon: "none" });
              }
            },
            fail: () => {
              common_vendor.index.hideLoading();
              common_vendor.index.showToast({ title: "上传失败，请检查网络", icon: "none" });
            }
          });
        }
      });
    },
    toggleGrok() {
      this.grokRunning = !this.grokRunning;
      if (this.grokRunning) {
        if (this.aiRunning)
          this.stopAI();
        this.aiMessage = "Grok 模式已启动...";
        this.isAnalyzing = false;
        this.analyzeGrokScene();
        this.grokTimer = setInterval(this.analyzeGrokScene, 5e3);
      } else {
        this.stopGrok();
      }
    },
    stopGrok() {
      if (this.grokTimer)
        clearInterval(this.grokTimer);
      this.grokRunning = false;
      if (!this.aiRunning) {
        this.aiMessage = "";
        this.isAnalyzing = false;
      }
    },
    analyzeGrokScene() {
      if (!this.grokRunning || this.isAnalyzing || this.isSpeaking)
        return;
      const ctx = common_vendor.index.createCameraContext();
      ctx.takePhoto({
        quality: "normal",
        success: (res) => {
          const path = res.tempFilePath || res.tempImagePath;
          if (path) {
            this.isAnalyzing = true;
            this.uploadForGrok(path);
          }
        },
        fail: () => {
          common_vendor.index.__f__("log", "at pages/camera/index.vue:328", "Grok 自动拍照失败");
        }
      });
    },
    uploadForGrok(filePath) {
      common_vendor.index.uploadFile({
        url: `${this.serverUrl}/analyze-grok`,
        filePath,
        name: "file",
        success: (res) => {
          if (this.grokRunning && res.statusCode === 200) {
            try {
              const data = JSON.parse(res.data);
              if (data.advice)
                this.aiMessage = `[Grok] ${data.advice}`;
            } catch (e) {
              common_vendor.index.__f__("error", "at pages/camera/index.vue:341", "解析失败", e);
            }
          }
          this.isAnalyzing = false;
        },
        fail: () => {
          if (this.grokRunning)
            this.aiMessage = "Grok 连接失败";
          this.isAnalyzing = false;
        }
      });
    },
    toggleAI() {
      this.aiRunning = !this.aiRunning;
      if (this.aiRunning) {
        if (this.grokRunning)
          this.stopGrok();
        this.aiMessage = "AI 助手启动中...";
        this.isAnalyzing = false;
        this.isSpeaking = false;
        this.analyzeScene();
        this.aiTimer = setInterval(this.analyzeScene, 5e3);
      } else {
        this.stopAI();
      }
    },
    stopAI() {
      if (this.aiTimer)
        clearInterval(this.aiTimer);
      this.aiRunning = false;
      if (!this.grokRunning) {
        this.aiMessage = "";
        this.isAnalyzing = false;
        this.isSpeaking = false;
      }
      if (this.audioContext)
        this.audioContext.stop();
    },
    analyzeScene() {
      if (!this.aiRunning || this.isAnalyzing || this.isSpeaking)
        return;
      const ctx = common_vendor.index.createCameraContext();
      ctx.takePhoto({
        quality: "low",
        success: (res) => {
          const path = res.tempFilePath || res.tempImagePath;
          if (path) {
            this.isAnalyzing = true;
            this.uploadForAI(path);
          }
        }
      });
    },
    uploadForAI(filePath) {
      common_vendor.index.uploadFile({
        url: `${this.serverUrl}/analyze`,
        filePath,
        name: "file",
        formData: { "need_audio": this.isAudioEnabled ? "true" : "false" },
        success: (res) => {
          if (this.aiRunning && res.statusCode === 200) {
            const data = JSON.parse(res.data);
            if (data.advice) {
              this.aiMessage = data.advice;
              if (this.isAudioEnabled && data.audioUrl) {
                this.playAudio(data.audioUrl);
                return;
              }
            }
          }
          this.isAnalyzing = false;
        },
        fail: () => {
          if (this.aiRunning)
            this.aiMessage = "网络连接异常";
          this.isAnalyzing = false;
        }
      });
    },
    switchCamera() {
      this.cameraPosition = this.cameraPosition === "back" ? "front" : "back";
      common_vendor.index.vibrateShort();
    },
    initCamera() {
      common_vendor.index.authorize({
        scope: "scope.camera",
        success: () => {
          this.isAuth = true;
          common_vendor.index.authorize({ scope: "scope.writePhotosAlbum", fail: () => {
          } });
        },
        fail: () => {
          this.isAuth = false;
        }
      });
    },
    initAudioContext() {
      this.audioContext = common_vendor.index.createInnerAudioContext();
      this.audioContext.onEnded(() => this.onAudioFinished());
      this.audioContext.onError(() => this.onAudioFinished());
    },
    onAudioFinished() {
      this.isSpeaking = false;
      this.isAnalyzing = false;
    },
    showIpConfig() {
      common_vendor.index.showModal({
        title: "配置",
        editable: true,
        content: this.serverUrl,
        success: (res) => {
          if (res.confirm && res.content) {
            this.serverUrl = res.content;
            utils_request.setBaseUrl(res.content);
          }
        }
      });
    },
    toggleAudio() {
      this.isAudioEnabled = !this.isAudioEnabled;
      if (!this.isAudioEnabled && this.isSpeaking) {
        this.audioContext.stop();
        this.onAudioFinished();
      }
      common_vendor.index.showToast({ title: this.isAudioEnabled ? "语音开启" : "语音关闭", icon: "none" });
    },
    playAudio(url) {
      this.isSpeaking = true;
      this.audioContext.src = url;
      this.audioContext.play();
    },
    takePhoto() {
      if (!this.isAuth)
        return;
      const ctx = common_vendor.index.createCameraContext();
      common_vendor.index.vibrateShort();
      ctx.takePhoto({
        quality: "high",
        success: (res) => {
          const path = res.tempFilePath || res.tempImagePath;
          if (path)
            this.savePhotoSafe(path);
        }
      });
    },
    savePhotoSafe(path) {
      common_vendor.index.saveImageToPhotosAlbum({
        filePath: path,
        success: () => common_vendor.index.showToast({ title: "已存入相册" }),
        fail: () => common_vendor.index.showToast({ title: "保存失败", icon: "none" })
      });
    },
    toggleFlash() {
      const modes = ["off", "on", "torch"];
      this.flashMode = modes[(modes.indexOf(this.flashMode) + 1) % 3];
    },
    setGrid(t) {
      this.gridType = t;
    },
    setTemplate(t) {
      this.activeTemplate = t;
      this.templateName = t === "portrait" ? "人像" : t === "food" ? "美食" : t === "scenery" ? "风景" : "";
      this.customSketchUrl = "";
      this.showTemplates = false;
    },
    openSettings() {
      common_vendor.index.openSetting();
    },
    onCameraError() {
      common_vendor.index.showToast({ title: "相机异常", icon: "none" });
    }
  }
};
function _sfc_render(_ctx, _cache, $props, $setup, $data, $options) {
  return common_vendor.e({
    a: $data.isAuth
  }, $data.isAuth ? common_vendor.e({
    b: $data.gridType === "nine"
  }, $data.gridType === "nine" ? {} : {}, {
    c: $data.gridType === "third"
  }, $data.gridType === "third" ? {} : {}, {
    d: $data.activeTemplate
  }, $data.activeTemplate ? {
    e: common_vendor.t($data.templateName),
    f: common_vendor.n($data.activeTemplate)
  } : {}, {
    g: $data.customSketchUrl
  }, $data.customSketchUrl ? {
    h: $data.customSketchUrl
  } : {}, {
    i: $data.isLevelEnabled
  }, $data.isLevelEnabled ? {
    j: $data.isLeveled ? 1 : "",
    k: $data.isFlat ? 1 : "",
    l: "rotate(" + $data.tiltAngle + "deg)"
  } : {}, {
    m: $data.aiMessage
  }, $data.aiMessage ? {
    n: common_vendor.t($data.isSpeaking ? "🔊" : $data.isAnalyzing ? "⌛" : $data.grokRunning ? "🧠" : "🤖"),
    o: common_vendor.t($data.aiMessage)
  } : {}, {
    p: $data.cameraPosition,
    q: $data.flashMode,
    r: common_vendor.o((...args) => $options.onCameraError && $options.onCameraError(...args))
  }) : {
    s: common_vendor.o((...args) => $options.openSettings && $options.openSettings(...args))
  }, {
    t: common_vendor.o((...args) => $options.switchCamera && $options.switchCamera(...args)),
    v: common_vendor.t($options.flashDesc),
    w: common_vendor.o((...args) => $options.toggleFlash && $options.toggleFlash(...args)),
    x: common_vendor.o(($event) => $data.showTemplates = !$data.showTemplates),
    y: common_vendor.t($data.grokRunning ? "🟢" : "⚪"),
    z: common_vendor.o((...args) => $options.toggleGrok && $options.toggleGrok(...args)),
    A: common_vendor.t($data.isAudioEnabled ? "🔊" : "🔇"),
    B: common_vendor.o((...args) => $options.toggleAudio && $options.toggleAudio(...args)),
    C: common_vendor.t($data.aiRunning ? "🟢" : "⚪"),
    D: common_vendor.o((...args) => $options.toggleAI && $options.toggleAI(...args)),
    E: common_vendor.t($data.isLevelEnabled ? "🟢" : "⚪"),
    F: common_vendor.o((...args) => $options.toggleLevel && $options.toggleLevel(...args)),
    G: common_vendor.o((...args) => $options.showIpConfig && $options.showIpConfig(...args)),
    H: common_vendor.o((...args) => $options.takePhoto && $options.takePhoto(...args)),
    I: $data.showTemplates
  }, $data.showTemplates ? {
    J: $data.gridType === "none" ? 1 : "",
    K: common_vendor.o(($event) => $options.setGrid("none")),
    L: $data.gridType === "nine" ? 1 : "",
    M: common_vendor.o(($event) => $options.setGrid("nine")),
    N: $data.gridType === "third" ? 1 : "",
    O: common_vendor.o(($event) => $options.setGrid("third")),
    P: common_vendor.o(($event) => $options.setTemplate("portrait")),
    Q: common_vendor.o(($event) => $options.setTemplate("food")),
    R: common_vendor.o(($event) => $options.setTemplate("scenery")),
    S: common_vendor.o((...args) => $options.chooseAndUploadSketch && $options.chooseAndUploadSketch(...args)),
    T: common_vendor.o(($event) => $options.setTemplate("")),
    U: common_vendor.o(() => {
    }),
    V: common_vendor.o(($event) => $data.showTemplates = false)
  } : {});
}
const MiniProgramPage = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["render", _sfc_render], ["__scopeId", "data-v-3913aa5f"]]);
wx.createPage(MiniProgramPage);
//# sourceMappingURL=../../../.sourcemap/mp-weixin/pages/camera/index.js.map
