const groups = [
  { speciality: 'Cardiac', keywords: ['heart', 'cardiac', 'heart attack', 'bypass', 'valve', 'angioplasty', 'chest pain'] },
  { speciality: 'Neuro', keywords: ['stroke', 'brain', 'neuro', 'seizure', 'spinal', 'aneurysm'] },
  { speciality: 'Trauma', keywords: ['accident', 'trauma', 'injury', 'burn', 'fracture', 'road crash'] },
  { speciality: 'Cancer', keywords: ['cancer', 'oncology', 'tumor', 'tumour', 'chemotherapy', 'radiation'] },
  { speciality: 'Transplant', keywords: ['transplant', 'kidney', 'liver', 'organ'] },
  { speciality: 'Ortho', keywords: ['knee', 'hip', 'orthopedic', 'orthopaedic', 'joint replacement', 'bone'] },
  { speciality: 'Critical care', keywords: ['icu', 'critical', 'intensive care', 'respiratory', 'ventilator'] },
]

export function mapConditionToSpecialities(condition = '') {
  const query = condition.trim().toLowerCase()
  if (!query) return []
  const matches = groups.filter((group) => group.keywords.some((keyword) => query.includes(keyword)))
  return matches.length ? matches.map((group) => group.speciality) : ['Critical care']
}
