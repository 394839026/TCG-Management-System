const mongoose = require('mongoose')

// 赛事报名记录（每人每赛事一条，取消后再报名复用同一条）
const tournamentRegistrationSchema = new mongoose.Schema({
  tournament: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tournament',
    required: true,
    index: true,
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  status: {
    type: String,
    enum: ['active', 'cancelled'],
    default: 'active',
  },
  note: {
    type: String,
    default: '',
    maxlength: 200,
  },
  registeredAt: {
    type: Date,
    default: Date.now,
  },
}, {
  timestamps: true,
})

tournamentRegistrationSchema.index({ tournament: 1, user: 1 }, { unique: true })
tournamentRegistrationSchema.index({ user: 1, registeredAt: -1 })

module.exports = mongoose.model('TournamentRegistration', tournamentRegistrationSchema)
