const VIDEO = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };

/** Constraints for a camera, or for the rear camera if there is no id. */
export const constraintsFor = (id) => ({ ...VIDEO, ...(id ? { deviceId: { exact: id } } : { facingMode: 'environment' }) });

export async function openCamera(tries = 4) {
  if (!navigator.mediaDevices) throw new Error('needs HTTPS or localhost');
  try {
    return await navigator.mediaDevices.getUserMedia({ video: constraintsFor() });
  } catch (error) {
    // Another page or app may just be about to release the camera
    if (error.name !== 'NotReadableError' || tries === 1) throw error;
    await new Promise((resolve) => setTimeout(resolve, 500));
    return openCamera(tries - 1);
  }
}
