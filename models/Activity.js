
import mongoose from 'mongoose';

const activitySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  action: {
    type: String,
    required: true,
  },
  provider: {
    type: String,
    required: true,
    default: 'tenrai',
    trim: true,
    lowercase: true,
  },
  providerId: {
    type: String,
    required: true,
    trim: true,
  },
  malId: {
    type: Number,
    default: null,
  },
  animeTitle: {
    type: String,
    required: true,
  },
  imageUrl: {
    type: String,
    default: '',
  },
}, { timestamps: true });

activitySchema.index({ userId: 1, createdAt: -1 });

export default mongoose.model('Activity', activitySchema);
