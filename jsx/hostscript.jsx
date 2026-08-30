/**
 * hostscript.jsx - ExtendScript for Premiere Pro 2020
 * Handles all Premiere Pro operations for Transform Zoom extension
 */

#target premierepro

// Global variables for undo support
var g_lastOperation = null;
var g_previousTransformState = null;

/**
 * Get the active sequence
 */
function getActiveSequence() {
    var project = app.project;
    if (!project) {
        return { error: "No project is open" };
    }
    
    var sequence = project.activeSequence;
    if (!sequence) {
        return { error: "No sequence is active" };
    }
    
    return { sequence: sequence };
}

/**
 * Get the currently selected clip in the active sequence
 */
function getSelectedClip() {
    var seqResult = getActiveSequence();
    if (seqResult.error) {
        return seqResult;
    }
    
    var sequence = seqResult.sequence;
    var selection = sequence.getSelection();
    
    if (!selection || selection.length === 0) {
        return { error: "No clip is selected" };
    }
    
    // Get the first selected clip
    var clip = selection[0];
    
    // Verify it's a track item with media
    if (!clip || !clip.start || !clip.end) {
        return { error: "Invalid clip selected" };
    }
    
    return { 
        clip: clip,
        sequence: sequence,
        trackIndex: clip.trackIndex
    };
}

/**
 * Get current playhead time in seconds
 */
function getCurrentTime() {
    var seqResult = getActiveSequence();
    if (seqResult.error) {
        return seqResult;
    }
    
    var sequence = seqResult.sequence;
    var time = sequence.CTI.time;
    
    return { time: time };
}

/**
 * Convert ticks to seconds
 */
function ticksToSeconds(ticks) {
    return ticks / 254016000000;
}

/**
 * Convert seconds to ticks
 */
function secondsToTicks(seconds) {
    return Math.round(seconds * 254016000000);
}

/**
 * Get clip local time (time within the clip, not absolute sequence time)
 */
function getClipLocalTime(clip, sequenceTime) {
    var clipStart = ticksToSeconds(clip.start.seconds);
    var clipLocalTime = sequenceTime - clipStart;
    return clipLocalTime;
}

/**
 * Export current frame using QE DOM
 */
function exportCurrentFrame() {
    try {
        var seqResult = getActiveSequence();
        if (seqResult.error) {
            return seqResult;
        }
        
        var sequence = seqResult.sequence;
        
        // Initialize QE DOM if needed
        if (!qe) {
            qe = new Object();
        }
        
        // Get current time
        var currentTime = sequence.CTI.time;
        
        // Create temporary file path
        var tempPath = Folder.temp.fsName + "/transform_zoom_frame.png";
        
        // Use Export Frame command
        var exportSuccess = false;
        
        // Try using the sequence's exportFrame method
        try {
            // Get video track dimensions
            var videoTracks = sequence.videoTracks;
            if (videoTracks.numTracks > 0) {
                var width = sequence.videoFrameWidth;
                var height = sequence.videoFrameHeight;
                
                // Export frame at current time
                var result = sequence.exportFrame(currentTime, tempPath, "PNG", width, height, true);
                exportSuccess = true;
            }
        } catch (e) {
            // Fallback: try alternative method
            try {
                // Use application's export frame
                app.project.exportFrame(sequence, currentTime, tempPath);
                exportSuccess = true;
            } catch (e2) {
                exportSuccess = false;
            }
        }
        
        if (exportSuccess) {
            var fileRef = new File(tempPath);
            if (fileRef.exists) {
                return { 
                    success: true, 
                    path: tempPath,
                    width: sequence.videoFrameWidth,
                    height: sequence.videoFrameHeight
                };
            }
        }
        
        return { error: "Failed to export frame" };
        
    } catch (e) {
        return { error: "Export frame error: " + e.toString() };
    }
}

/**
 * Get or create Transform effect on a clip
 */
function getOrCreateTransformEffect(clip) {
    try {
        // Check if Transform effect already exists
        var effects = clip.effects;
        var transformEffect = null;
        
        for (var i = 0; i < effects.numEffects; i++) {
            var effect = effects[i];
            if (effect.displayName === "Transform" || effect.name === "Transform") {
                transformEffect = effect;
                break;
            }
        }
        
        // If not found, add it
        if (!transformEffect) {
            // Add Transform effect from Video Effects > Distort > Transform
            try {
                // Try adding by name
                clip.applyEffect("Transform", "Video Effects", "Distort");
                
                // Refresh effects list
                effects = clip.effects;
                for (var j = 0; j < effects.numEffects; j++) {
                    var eff = effects[j];
                    if (eff.displayName === "Transform" || eff.name === "Transform") {
                        transformEffect = eff;
                        break;
                    }
                }
            } catch (addErr) {
                // Alternative: use component ID
                try {
                    clip.applyEffect("AVID Transform", "Video Effects", "Distort");
                    effects = clip.effects;
                    for (var k = 0; k < effects.numEffects; k++) {
                        var ef = effects[k];
                        if (ef.displayName === "Transform" || ef.name === "Transform") {
                            transformEffect = ef;
                            break;
                        }
                    }
                } catch (e) {
                    return { error: "Cannot add Transform effect: " + e.toString() };
                }
            }
        }
        
        if (!transformEffect) {
            return { error: "Transform effect not found or could not be added" };
        }
        
        return { effect: transformEffect };
        
    } catch (e) {
        return { error: "Error getting Transform effect: " + e.toString() };
    }
}

/**
 * Get Transform effect properties (Position and Scale)
 */
function getTransformProperties(effect) {
    try {
        var components = effect.components;
        var positionProp = null;
        var scaleProp = null;
        var rotationProp = null;
        
        for (var i = 0; i < components.numProperties; i++) {
            var prop = components[i];
            var propName = prop.displayName || prop.name;
            
            if (propName.indexOf("Position") >= 0 || propName.indexOf("position") >= 0) {
                positionProp = prop;
            } else if (propName.indexOf("Scale") >= 0 || propName.indexOf("scale") >= 0) {
                scaleProp = prop;
            } else if (propName.indexOf("Rotation") >= 0 || propName.indexOf("rotation") >= 0) {
                rotationProp = prop;
            }
        }
        
        if (!positionProp || !scaleProp) {
            return { error: "Transform Position/Scale properties not found" };
        }
        
        return {
            position: positionProp,
            scale: scaleProp,
            rotation: rotationProp
        };
        
    } catch (e) {
        return { error: "Error getting Transform properties: " + e.toString() };
    }
}

/**
 * Get current values of Transform properties
 */
function getCurrentTransformValues(positionProp, scaleProp, rotationProp) {
    try {
        var positionValue = [0, 0];
        var scaleValue = 100;
        var rotationValue = 0;
        
        if (positionProp && positionProp.value !== undefined) {
            positionValue = positionProp.value;
        }
        
        if (scaleProp && scaleProp.value !== undefined) {
            scaleValue = scaleProp.value;
        }
        
        if (rotationProp && rotationProp.value !== undefined) {
            rotationValue = rotationProp.value;
        }
        
        return {
            position: positionValue,
            scale: scaleValue,
            rotation: rotationValue
        };
        
    } catch (e) {
        return { error: "Error reading Transform values: " + e.toString() };
    }
}

/**
 * Enable keyframing on a property
 */
function enableKeyframing(prop) {
    try {
        if (prop && prop.setTimeVarying) {
            prop.setTimeVarying(true);
        }
        return true;
    } catch (e) {
        return false;
    }
}

/**
 * Set a keyframe at a specific time
 */
function setKeyframe(prop, timeTicks, value) {
    try {
        if (prop && prop.setValueAtTime) {
            prop.setValueAtTime(timeTicks, value);
            return true;
        }
        return false;
    } catch (e) {
        return false;
    }
}

/**
 * Apply zoom animation with Transform effect
 */
function applyZoomAnimation(startPosition, startScale, endPosition, endScale, startTime, endTime, interpolationType) {
    try {
        var clipResult = getSelectedClip();
        if (clipResult.error) {
            return clipResult;
        }
        
        var clip = clipResult.clip;
        var sequence = clipResult.sequence;
        
        // Get or create Transform effect
        var effectResult = getOrCreateTransformEffect(clip);
        if (effectResult.error) {
            return effectResult;
        }
        
        var transformEffect = effectResult.effect;
        
        // Get properties
        var propsResult = getTransformProperties(transformEffect);
        if (propsResult.error) {
            return propsResult;
        }
        
        var positionProp = propsResult.position;
        var scaleProp = propsResult.scale;
        
        // Store previous state for undo
        g_previousTransformState = {
            clip: clip,
            startPosition: startPosition,
            startScale: startScale,
            endPosition: endPosition,
            endScale: endScale
        };
        
        // Enable keyframing
        enableKeyframing(positionProp);
        enableKeyframing(scaleProp);
        
        // Calculate times in ticks
        var startTicks = secondsToTicks(startTime);
        var endTicks = secondsToTicks(endTime);
        
        // Verify end time doesn't exceed clip duration
        var clipDuration = ticksToSeconds(clip.end.seconds - clip.start.seconds);
        var endTimeSeconds = endTime;
        
        if (endTimeSeconds > clipDuration) {
            // Adjust to clip duration
            endTimeSeconds = clipDuration - 0.1; // Leave small buffer
            endTicks = secondsToTicks(endTimeSeconds);
        }
        
        // Create START keyframe at current playhead position
        // Preserve existing values
        setKeyframe(positionProp, startTicks, startPosition);
        setKeyframe(scaleProp, startTicks, startScale);
        
        // Create END keyframe at calculated end time
        // Apply new zoom values
        setKeyframe(positionProp, endTicks, endPosition);
        setKeyframe(scaleProp, endTicks, endScale);
        
        // Set interpolation type if supported
        if (interpolationType === "linear" && positionProp.setInterpolationTypeAtTime) {
            try {
                positionProp.setInterpolationTypeAtTime(startTicks, "LINEAR");
                positionProp.setInterpolationTypeAtTime(endTicks, "LINEAR");
                scaleProp.setInterpolationTypeAtTime(startTicks, "LINEAR");
                scaleProp.setInterpolationTypeAtTime(endTicks, "LINEAR");
            } catch (interpErr) {
                // Interpolation setting not available, continue anyway
            }
        }
        
        // Store operation for undo
        g_lastOperation = {
            type: "zoom",
            clip: clip,
            effect: transformEffect,
            startTime: startTime,
            endTime: endTimeSeconds
        };
        
        return { 
            success: true,
            message: "Zoom animation applied successfully",
            startTime: startTime,
            endTime: endTimeSeconds
        };
        
    } catch (e) {
        return { error: "Apply zoom animation error: " + e.toString() };
    }
}

/**
 * Undo the last zoom operation
 */
function undoLastZoom() {
    try {
        if (!g_lastOperation || !g_previousTransformState) {
            return { error: "No operation to undo" };
        }
        
        var clip = g_previousTransformState.clip;
        var effectResult = getOrCreateTransformEffect(clip);
        
        if (effectResult.error) {
            return effectResult;
        }
        
        var transformEffect = effectResult.effect;
        var propsResult = getTransformProperties(transformEffect);
        
        if (propsResult.error) {
            return propsResult;
        }
        
        var positionProp = propsResult.position;
        var scaleProp = propsResult.scale;
        
        // Remove keyframes created by the last operation
        var startTicks = secondsToTicks(g_lastOperation.startTime);
        var endTicks = secondsToTicks(g_lastOperation.endTime);
        
        // Reset to original values at start time
        if (positionProp && positionProp.setValueAtTime) {
            positionProp.setValueAtTime(startTicks, g_previousTransformState.startPosition);
            positionProp.setValueAtTime(endTicks, g_previousTransformState.endPosition);
        }
        
        if (scaleProp && scaleProp.setValueAtTime) {
            scaleProp.setValueAtTime(startTicks, g_previousTransformState.startScale);
            scaleProp.setValueAtTime(endTicks, g_previousTransformState.endScale);
        }
        
        // Clear stored operation
        g_lastOperation = null;
        g_previousTransformState = null;
        
        return { success: true, message: "Undo successful" };
        
    } catch (e) {
        return { error: "Undo error: " + e.toString() };
    }
}

/**
 * Get clip information including duration and bounds
 */
function getClipInfo() {
    try {
        var clipResult = getSelectedClip();
        if (clipResult.error) {
            return clipResult;
        }
        
        var clip = clipResult.clip;
        var sequence = clipResult.sequence;
        
        var clipStart = ticksToSeconds(clip.start.seconds);
        var clipEnd = ticksToSeconds(clip.end.seconds);
        var clipDuration = clipEnd - clipStart;
        
        return {
            success: true,
            clipStart: clipStart,
            clipEnd: clipEnd,
            clipDuration: clipDuration,
            sequenceTime: ticksToSeconds(sequence.CTI.time),
            width: sequence.videoFrameWidth,
            height: sequence.videoFrameHeight
        };
        
    } catch (e) {
        return { error: "Get clip info error: " + e.toString() };
    }
}

/**
 * Main entry point for applying zoom
 */
function main(action, params) {
    try {
        switch (action) {
            case "getClipInfo":
                return getClipInfo();
                
            case "exportFrame":
                return exportCurrentFrame();
                
            case "applyZoom":
                return applyZoomAnimation(
                    params.startPosition,
                    params.startScale,
                    params.endPosition,
                    params.endScale,
                    params.startTime,
                    params.endTime,
                    params.interpolation
                );
                
            case "undo":
                return undoLastZoom();
                
            default:
                return { error: "Unknown action: " + action };
        }
    } catch (e) {
        return { error: "Main function error: " + e.toString() };
    }
}
