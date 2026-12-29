
const mongoose = require("mongoose");

const fileSchema = new mongoose.Schema(
    {
        projectId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Project",
            required: true
        },

        name: {
            type: String,
            required: true,
            trim: true
        },

        language: {
            type: String,
            required: true
        },

        content: {
            type: String,
            default: ""
        },

        revision: {
            type: Number,
            default: 0,
            min: 0
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model("File", fileSchema);
