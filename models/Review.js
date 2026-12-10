import mongoose from 'mongoose';

const reviewSchema = new mongoose.Schema({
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
  // Copied from the catalogue when the review is saved, so a profile can list
  // reviews without looking every anime up again. Reviews written before
  // these fields existed have them empty until they are next edited.
  animeTitle: {
    type: String,
    default: '',
    trim: true,
  },
  imageUrl: {
    type: String,
    default: '',
  },
  rating: {
    type: Number,
    required: true,
    min: 1,
    max: 10,
  },
  body: {
    type: String,
    required: true,
    trim: true,
  },
  likes: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  }],
}, { timestamps: true });

reviewSchema.index(
  { userId: 1, provider: 1, providerId: 1 },
  { unique: true },
);

// A profile lists a user's reviews, newest first.
reviewSchema.index({ userId: 1, createdAt: -1 });

export default mongoose.model('Review', reviewSchema);