/**
 * CSInterface - Adobe CEP Library
 * Simplified version for Premiere Pro 2020 (CEP 9)
 */

function CSInterface() {
    this.hostEnvironment = null;
}

CSInterface.prototype.getHostEnvironment = function() {
    if (!this.hostEnvironment) {
        this.hostEnvironment = JSON.parse(window.__adobe_cep__.getHostEnvironment());
    }
    return this.hostEnvironment;
};

CSInterface.prototype.evalScript = function(script, callback) {
    window.__adobe_cep__.evalScript(script, callback);
};

CSInterface.prototype.getSystemPath = function(pathType) {
    return window.cep.util.getSystemPath(pathType);
};

CSInterface.prototype.openURLInDefaultBrowser = function(url) {
    window.cep.util.openURLInDefaultBrowser(url);
};

// Event types
CSInterface.THEME_COLOR_CHANGED_EVENT = "com.adobe.csxs.events.ThemeColorChanged";
CSInterface.APPLICATION_STATE_CHANGED_EVENT = "com.adobe.csxs.events.ApplicationStateChanged";

// System path types
CSInterface.SystemPath.USER_DATA = "userData";
CSInterface.SystemPath.COMMON_FILES = "commonFiles";
CSInterface.SystemPath.MY_DOCUMENTS = "myDocuments";
CSInterface.SystemPath.APPLICATION = "application";
CSInterface.SystemPath.EXTENSION = "extension";
CSInterface.SystemPath.HOST_APPLICATION = "hostApplication";

window.CSInterface = CSInterface;
