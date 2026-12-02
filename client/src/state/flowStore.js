import { create } from 'zustand'

export const useFlowStore = create((set) => ({
  step: 'condition',
  condition: '',
  pickupLocation: null,
  selectedHospital: null,
  setCondition: (condition) => set({ condition }),
  setPickupLocation: (pickupLocation) => set({ pickupLocation }),
  setSelectedHospital: (selectedHospital) => set({ selectedHospital }),
  setStep: (step) => set({ step }),
  goBack: () => set((state) => ({ step: state.step === 'journey' ? 'hospitals' : 'condition' })),
}))
