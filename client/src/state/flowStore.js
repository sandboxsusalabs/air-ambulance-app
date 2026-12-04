import { create } from 'zustand'

export const useFlowStore = create((set) => ({
  step: 'condition',
  condition: '',
  pickupLocation: null,
  selectedHospital: null,
  nativeBackHandler: null,
  setCondition: (condition) => set({ condition }),
  setPickupLocation: (pickupLocation) => set({ pickupLocation }),
  setSelectedHospital: (selectedHospital) => set({ selectedHospital }),
  setStep: (step) => set({ step }),
  setNativeBackHandler: (nativeBackHandler) => set({ nativeBackHandler }),
  goBack: () => set((state) => ({ step: state.step === 'journey' ? 'hospitals' : 'condition' })),
}))
