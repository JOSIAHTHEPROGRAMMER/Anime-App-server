
import mongoose from 'mongoose';

const watchlistSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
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
  title: {
    type: String,
    required: true,
    trim: true,
  },
  imageUrl: {
    type: String,
    default: '',
  },
  totalEpisodes: {
    type: Number,
    default: 0,
    min: 0,
  },
  progress: {
    type: Number,
    default: 0,
    min: 0,
  },
  status: {
    type: String,
    enum: ['watching', 'completed', 'planning', 'paused', 'dropped'],
    default: 'planning',
  },
}, { timestamps: true });

watchlistSchema.index(
  { userId: 1, provider: 1, providerId: 1 },
  { unique: true },
);

export default mongoose.model('Watchlist', watchlistSchema);
