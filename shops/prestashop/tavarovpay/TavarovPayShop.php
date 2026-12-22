<?php
/**
 * PrestaShop side of the shared core: database, cache and log.
 *
 * @author    Tavarov
 * @copyright 2026 Tavarov
 * @license   https://opensource.org/licenses/MIT MIT License
 */
if (!defined('_PS_VERSION_')) {
    exit;
}

class TavarovPayShop
{
    public function query($sql)
    {
        $db = Db::getInstance();

        return preg_match('/^\s*SELECT/i', $sql) ? $db->executeS($sql, true, false) : $db->execute($sql, false);
    }

    public function escape($s)
    {
        return pSQL($s, true);
    }

    public function prefix()
    {
        return _DB_PREFIX_;
    }

    public function getCache($name)
    {
        return (string) Configuration::getGlobalValue('TAVAROV_PAY_' . strtoupper($name));
    }

    public function setCache($name, $value)
    {
        Configuration::updateGlobalValue('TAVAROV_PAY_' . strtoupper($name), $value);
    }

    public function log($msg)
    {
        if (Configuration::get('TAVAROV_PAY_DEBUG')) {
            PrestaShopLogger::addLog('Tavarov Pay: ' . $msg, 2);
        }
    }
}
