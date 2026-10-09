/** The viewer never auto-lays out a diagram. This stands in for ELK (about 1.4 MB) in the viewer builds, where the IIFE bundle would otherwise inline it. */
export default class ElkUnavailable {
  layout(): Promise<never> {
    return Promise.reject(new Error('Auto-layout is not available in the viewer.'));
  }
}
