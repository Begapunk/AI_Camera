// api/selfieApi.js
const BASE_URL = 'http://192.168.248.127:5001';

// URL 自动补全
const fixUrl = (path) => {
  if (!path) return null;
  if (path.startsWith('http')) return path;
  const normalizedPath = path.startsWith('/') ? path : '/' + path;
  return BASE_URL + normalizedPath;
};

// 带超时上传
const uploadWithTimeout = (options, timeout = 30000) => {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('请求超时')), timeout);

    uni.uploadFile({
      ...options,
      url: fixUrl(options.url),
      header: {
        // 后期可加 token
        // 'token': uni.getStorageSync('token')
      },
      success: (res) => {
        clearTimeout(timer);
        resolve(res);
      },
      fail: (err) => {
        clearTimeout(timer);
        reject(err);
      }
    });
  });
};

// 统一请求封装
const uploadApi = async ({
  url,
  filePath,
  formData = {},
  loadingText = '处理中...'
}) => {
  uni.showLoading({ title: loadingText, mask: true });

  try {
    const { data } = await uploadWithTimeout({
      filePath,
      name: 'file',
      formData,
      url
    });

    const result = typeof data === 'string' ? JSON.parse(data) : data;

    if (result.error) throw new Error(result.error);
    if (result.audioUrl) result.audioUrl = fixUrl(result.audioUrl);

    return result.code === 200 ? result.data : result;

  } catch (err) {
    console.error('API错误：', err);
    throw err;
  } finally {
    uni.hideLoading();
  }
};

// ====================== 业务接口 ======================

export function analyzeSelfie(filePath, needAudio = true) {
  return uploadApi({
    url: '/analyze',
    filePath,
    loadingText: 'AI分析中...',
    formData: { need_audio: String(needAudio) }
  });
}

export function analyzeEnv(filePath) {
  return uploadApi({
    url: '/analyze-env',
    filePath,
    loadingText: '环境分析中...'
  });
}

export function analyzeSelfieGrok(filePath) {
  return uploadApi({
    url: '/analyze-grok',
    filePath,
    loadingText: '毒舌吐槽中...'
  });
}

export function smartAnalyze(filePath, mode = 'person', tiltAngle = 0) {
  return uploadApi({
    url: '/smart-analyze',
    filePath,
    loadingText: '智能构图分析中...',
    formData: {
      mode,
      tilt_angle: String(tiltAngle)
    }
  });
}

export function analyzeTemplate(filePath, saveAsTemplate = false) {
  return uploadApi({
    url: '/analyze-template',
    filePath,
    loadingText: '评分中...',
    formData: { save_as_template: String(saveAsTemplate) }
  });
}

export default {
  analyzeSelfie,
  analyzeEnv,
  analyzeSelfieGrok,
  smartAnalyze,
  analyzeTemplate
};